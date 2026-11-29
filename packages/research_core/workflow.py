"""Single-operator review protocol over immutable project records."""
from __future__ import annotations

import hashlib
from collections.abc import Sequence

from workers import camels_kr
from workers.fixture import FixtureError, run_fixture

from . import camels_pilot
from .store import Conflict, LabError, Store

from .protocol import (
    ARTIFACT_KINDS, OUTCOMES, STAGES,
    DEMO_SHA256 as DEMO_SHA256, EXAMPLE_INPUTS as EXAMPLE_INPUTS,
    json_digest, record_ref, validate_content, validate_fixture_inputs, validate_text,
)
from .reproduction import verification_instructions, verify_bundle as verify_bundle

def _state(records: Sequence[dict]) -> tuple[dict, dict]:
    current, decisions = {}, {}
    for record in records:
        kind, body = record["kind"], record["payload"]
        if kind == "revision":
            for stage in STAGES[STAGES.index(body["stage"]):]:
                current.pop(stage, None)
                decisions.pop(stage, None)
        elif kind in ("artifact", "run") and body.get("stage") in ARTIFACT_KINDS:
            current[body["stage"]] = record
            decisions.pop(body["stage"], None)
        elif kind == "gate_decision":
            stage = body["from_stage"]
            if body["decision"] == "accepted":
                decisions[stage] = record
            else:
                decisions.pop(stage, None)
    return current, decisions


def current_artifacts(records: Sequence[dict]) -> dict:
    """Return active stage artifacts, including the latest unsuccessful run."""
    return _state(records)[0]


def accepted_inputs(records: Sequence[dict]) -> dict:
    """Return artifacts still covered by a human decision on their exact bytes."""
    current, decisions = _state(records)
    return {stage: current[stage] for stage, decision in decisions.items()
            if stage in current and record_ref(current[stage]) == decision["payload"]["artifact"]}


def _ready_inputs(project: dict, records: list[dict]) -> dict:
    if project["status"] in ("paused", "rejected"):
        raise LabError("reopen this stage with a reason before continuing")
    stage = project["stage"]
    accepted = accepted_inputs(records)
    if any(prior not in accepted for prior in STAGES[:STAGES.index(stage)]):
        raise LabError("a prerequisite gate lacks an active accepted artifact")
    return accepted


def _check_prior_holdouts(content: dict, protocol: dict, records: list[dict]) -> None:
    """A revised protocol cannot silently recycle an accepted evaluation partition."""
    accepted_data = {r["payload"]["artifact"]["id"] for r in records
                     if r["kind"] == "gate_decision" and r["payload"]["stage"] == "data"
                     and r["payload"]["decision"] == "accepted"}
    evaluation = set(content["split"]["evaluation_ids"])
    for record in records:
        if record["id"] not in accepted_data:
            continue
        body = record["payload"]
        old = body["content"]
        if "split" not in old or record_ref(protocol) in body["depends_on"]:
            continue
        same_dataset = (old["sha256"] == content["sha256"] or
                        (old["provider"], old["identifier"]) == (content["provider"], content["identifier"]))
        if same_dataset and evaluation.intersection(old["split"]["evaluation_ids"]):
            raise LabError("the revised confirmatory protocol reuses a previously frozen evaluation group")


def submit(store: Store, id: str, revision: int, request_id: str, actor: str, content: dict) -> dict:
    validate_text(actor, "actor", 120)

    def apply(project, records):
        stage = project["stage"]
        inputs = _ready_inputs(project, records)
        validate_content(stage, content, inputs)
        if stage == "data" and "split" in content:
            _check_prior_holdouts(content, inputs["hypothesis"], records)
        prior = current_artifacts(records).get(stage)
        demo = (stage == "data" and content["kind"] == "demo") or any(
            record["payload"]["evidence_class"] == "demo" for record in inputs.values())
        body = {"stage": stage, "artifact_kind": ARTIFACT_KINDS[stage], "actor": actor,
                "evidence_class": "demo" if demo else "human_record",
                "depends_on": [record_ref(item) for item in inputs.values()], "content": content,
                "supersedes": record_ref(prior) if prior else None}
        if stage == "hypothesis":
            body["question"] = project["question"]
        if stage == "manuscript":
            body["claim_basis"] = record_ref(inputs[content["basis_stage"]])
        return {"status": "review_pending"}, [{"kind": "artifact", "payload": body}]

    return store.mutate(id, revision, request_id, "submit", {"actor": actor, "content": content}, apply)


def decide(store: Store, id: str, revision: int, request_id: str, actor: str,
           decision: str, rationale: str, outcome: str = "not_evaluated") -> dict:
    validate_text(actor, "actor", 120)
    validate_text(rationale, "rationale")
    if decision not in ("accepted", "paused", "rejected", "changes_requested"):
        raise LabError("invalid gate decision")
    if outcome not in OUTCOMES:
        raise LabError("invalid validation outcome")

    def apply(project, records):
        stage = project["stage"]
        inputs = _ready_inputs(project, records)
        if stage == "ready":
            raise LabError("all gates have decisions; use a revision or export approval")
        if outcome != "not_evaluated" and (stage != "validation" or decision != "accepted"):
            raise LabError("record a result outcome with the accepted validation report")
        artifact = current_artifacts(records).get(stage)
        next_stage = stage
        status = decision
        if decision == "accepted":
            if not artifact or project["status"] != "review_pending":
                raise LabError("submit a current stage artifact for review first")
            if stage == "analysis" and (artifact["kind"] != "run" or artifact["payload"]["status"] != "succeeded"):
                raise LabError("a successful reviewed computation is required")
            next_stage = STAGES[STAGES.index(stage) + 1]
            status = "draft"
        outcome_scope = "not_evaluated"
        if artifact and artifact["payload"]["evidence_class"] == "demo":
            outcome_scope = "illustrative"
        elif outcome != "not_evaluated" and inputs["analysis"]["payload"]["evidence_class"] == "development_estimate":
            outcome_scope = "exploratory_development"
        body = {"stage": stage, "gate": f"G{STAGES.index(stage) + 1}", "actor": actor,
                "expected_revision": revision, "decision": decision, "rationale": rationale,
                "from_stage": stage, "to_stage": next_stage, "outcome": outcome,
                "outcome_scope": outcome_scope,
                "artifact": record_ref(artifact) if artifact else None}
        return {"stage": next_stage, "status": status}, [{"kind": "gate_decision", "payload": body}]

    params = {"actor": actor, "decision": decision, "rationale": rationale, "outcome": outcome}
    return store.mutate(id, revision, request_id, "decide", params, apply)


def revise(store: Store, id: str, revision: int, request_id: str, actor: str,
           stage: str, reason: str, question: str | None = None) -> dict:
    validate_text(actor, "actor", 120)
    validate_text(reason, "reason")
    if stage not in ARTIFACT_KINDS:
        raise LabError("select an editable stage")
    if question is not None:
        validate_text(question, "question", 1000)
        if stage != "literature":
            raise LabError("a changed question requires a new literature review")

    def apply(project, records):
        if STAGES.index(stage) > STAGES.index(project["stage"]):
            raise LabError("cannot reopen a future stage")
        updates = {"stage": stage, "status": "draft"}
        body = {"actor": actor, "stage": stage, "from_stage": project["stage"], "reason": reason}
        if question is not None:
            updates["question"] = question
            body.update(previous_question=project["question"], question=question)
        return updates, [{"kind": "revision", "payload": body}]

    return store.mutate(id, revision, request_id, "revise", {
        "actor": actor, "stage": stage, "reason": reason, "question": question}, apply)


def fixture(store: Store, id: str, revision: int, request_id: str, actor: str) -> dict:
    return _analysis(store, id, revision, request_id, actor, method="fixture")


def camels_development(store: Store, id: str, revision: int, request_id: str, actor: str) -> dict:
    return _analysis(store, id, revision, request_id, actor, method="camels-run")


def _analysis(store: Store, id: str, revision: int, request_id: str, actor: str, *, method: str) -> dict:
    validate_text(actor, "actor", 120)

    def apply(project, records):
        inputs = _ready_inputs(project, records)
        if project["stage"] != "analysis":
            raise LabError(f"{method} requires the analysis stage")
        if method == "fixture":
            validate_fixture_inputs(inputs)
            evidence_class = "demo"
        else:
            camels_pilot.validate_inputs(project, inputs)
            evidence_class = "development_estimate"
        body = {"stage": "analysis", "actor": actor, "evidence_class": evidence_class,
                "depends_on": [record_ref(inputs[key]) for key in ("hypothesis", "data")]}
        prior = current_artifacts(records).get("analysis")
        body["supersedes"] = record_ref(prior) if prior else None
        try:
            if method == "fixture":
                body["result"] = run_fixture()
            else:
                body["result"] = camels_pilot.run(store.directory, inputs["data"]["payload"]["content"])
        except (FixtureError, camels_kr.PilotError, OSError, LabError) as error:
            # Commit the failed attempt; the operator may inspect it and deliberately retry.
            body.update(status="failed", error=str(error)[:500])
            status = "changes_requested"
        else:
            body["status"] = "succeeded"
            status = "review_pending"
        return {"status": status}, [{"kind": "run", "payload": body}]

    return store.mutate(id, revision, request_id, method, {"actor": actor}, apply)


def _release_contents(project: dict, records: list[dict]) -> dict:
    inputs = _ready_inputs(project, records)
    if project["stage"] != "ready" or set(inputs) != ARTIFACT_KINDS.keys():
        raise LabError("a local release requires all seven current gate decisions")
    run = inputs["analysis"]
    if run["kind"] != "run" or run["payload"]["evidence_class"] != "demo":
        raise LabError("only synthetic software walkthrough export is implemented")
    decisions = _state(records)[1]
    # Copy only active, explicitly reviewed artifacts. Exclude project metadata, origin,
    # discarded revisions, private audit history and model suggestions.
    stages = {key: {"artifact": inputs[key], "decision": decisions[key]} for key in ARTIFACT_KINDS}
    return {"schema_version": 1, "kind": "synthetic_software_walkthrough", "scope": "local_export_only",
            "evidence_class": "demo", "empirical_outcome": "not_evaluated",
            "limitations": "Only a software fixture was evaluated. No independent empirical result.",
            "reproduction": verification_instructions(), "stages": stages}


def approve_export(store: Store, id: str, revision: int, request_id: str, actor: str,
                   rationale: str, rights_checked: bool) -> dict:
    validate_text(actor, "actor", 120)
    validate_text(rationale, "rationale")
    if rights_checked is not True:
        raise LabError("confirm rights and privacy of the exact local draft contents")

    def apply(project, records):
        bundle = _release_contents(project, records)
        draft = bundle["stages"]["manuscript"]["artifact"]
        body = {"actor": actor, "rationale": rationale, "rights_checked": True,
                "scope": "local_export_only", "content_revision": revision, "approved_revision": revision + 1,
                "draft": record_ref(draft),
                "draft_sha256": hashlib.sha256(draft["payload"]["content"]["draft"].encode()).hexdigest(),
                "bundle_sha256": json_digest(bundle)}
        return {"status": "approved"}, [{"kind": "export_approval", "payload": body}]

    return store.mutate(id, revision, request_id, "approve_export", {
        "actor": actor, "rationale": rationale, "rights_checked": rights_checked}, apply)


def export_bundle(store: Store, id: str, revision: int) -> dict:
    project, records = store.read_project(id)
    if type(revision) is not int or project["revision"] != revision:
        raise Conflict("export requires the current project revision")
    if project["status"] != "approved":
        raise LabError("human local export approval required")
    approval = next((r for r in reversed(records)
                     if r["kind"] == "export_approval" and r["revision"] == revision), None)
    if approval is None:
        raise LabError("this revision has no local export approval")
    contents = _release_contents(project, records)
    if json_digest(contents) != approval["payload"]["bundle_sha256"]:
        raise LabError("approved contents failed digest verification")
    return {"contents": contents, "approval": approval}
