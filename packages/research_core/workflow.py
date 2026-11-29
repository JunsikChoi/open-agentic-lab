"""Single-operator review protocol over immutable project records."""
from __future__ import annotations

import hashlib
import re
from collections.abc import Sequence

from workers import camels_kr, variable_stars
from workers.fixture import FixtureError, run_fixture

from . import camels_pilot, evidence, variable_stars_pilot
from .store import Conflict, LabError, Store

from .protocol import (
    ARTIFACT_KINDS, OUTCOMES, SHA256_PATTERN, STAGES,
    DEMO_SHA256 as DEMO_SHA256, EXAMPLE_INPUTS as EXAMPLE_INPUTS,
    evidence_record_error, json_digest, record_ref, validate_content, validate_fixture_inputs,
    validate_reproduction, validate_text,
)
from .reproduction import (
    EMPIRICAL_KIND, empirical_limitations, empirical_verification_instructions, verification_instructions,
    verify_bundle as verify_bundle,
)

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


def _resolve_claims(claims: list[dict], records: list[dict]) -> list[dict]:
    """Pin each cited record by ID and digest; unknown or non-evidentiary records are refused."""
    by_id = {record["id"]: record for record in records}
    resolved = []
    for claim in claims:
        refs = {}
        for key, relation in (("evidence_ids", "supports"), ("counter_evidence_ids", "contradicts")):
            refs[relation] = []
            for record_id in claim[key]:
                record = by_id.get(record_id)
                if record is None:
                    raise LabError(f"claim {claim['id']!r} cites unknown record {record_id!r} in this project")
                reason = evidence_record_error(record)
                if reason:
                    raise LabError(f"claim {claim['id']!r} cannot cite record {record_id!r}: {reason}")
                refs[relation].append(record_ref(record))
        resolved.append({"claim_id": claim["id"], **refs})
    return resolved


def _clear_approval(project: dict) -> dict:
    """A new verification record changes the exportable contents; a prior export approval lapses."""
    return {"status": "draft"} if project["status"] == "approved" else {}


def record_reproduction(store: Store, id: str, revision: int, request_id: str, actor: str, report: dict) -> dict:
    """Record an operator-supplied reproduction attempt of one succeeded run, whatever its outcome."""
    validate_text(actor, "actor", 120)
    validate_reproduction(report)

    def apply(project, records):
        run = next((r for r in records if r["id"] == report["analysis_record_id"]), None)
        if run is None or run["kind"] != "run":
            raise LabError("analysis_record_id must identify an analysis run in this project")
        if run["payload"].get("status") != "succeeded":
            raise LabError("only a succeeded analysis run can be reproduced")
        result = run["payload"].get("result") or {}
        original_dataset = result.get("dataset_sha256")
        original_method = (result.get("method") or {}).get("sha256")
        if report["independent_data"] and report["dataset_sha256"] == original_dataset:
            raise LabError("independent_data cannot be true when the dataset digest equals the original run's")
        body = {
            "actor": actor, "reproducer": report["reproducer"], "analysis": record_ref(run),
            "evidence_class": "demo" if run["payload"]["evidence_class"] == "demo" else "reproduction_report",
            "method_sha256": report["method_sha256"], "dataset_sha256": report["dataset_sha256"],
            "method_matches_original": report["method_sha256"] == original_method,
            "dataset_matches_original": report["dataset_sha256"] == original_dataset,
            "independent_data": report["independent_data"], "outcome": report["outcome"],
            "metrics": report["metrics"], "original_metrics": result.get("metrics"), "notes": report["notes"],
            "verification": "operator_recorded",
        }
        return _clear_approval(project), [{"kind": "reproduction_report", "payload": body}]

    return store.mutate(id, revision, request_id, "record_reproduction", {"actor": actor, "report": report}, apply)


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
            if "claims" in content:
                body["claim_refs"] = _resolve_claims(content["claims"], records)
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


def variable_stars_development(store: Store, id: str, revision: int, request_id: str, actor: str) -> dict:
    return _analysis(store, id, revision, request_id, actor, method="variable-stars-run")


def _analysis(store: Store, id: str, revision: int, request_id: str, actor: str, *, method: str) -> dict:
    validate_text(actor, "actor", 120)

    def apply(project, records):
        inputs = _ready_inputs(project, records)
        if project["stage"] != "analysis":
            raise LabError(f"{method} requires the analysis stage")
        if method == "fixture":
            validate_fixture_inputs(inputs)
            evidence_class = "demo"
        elif method == "camels-run":
            camels_pilot.validate_inputs(project, inputs)
            evidence_class = "development_estimate"
        elif method == "variable-stars-run":
            variable_stars_pilot.validate_inputs(project, inputs)
            evidence_class = "development_estimate"
        else:
            raise LabError(f"unsupported analysis method: {method}")
        body = {"stage": "analysis", "actor": actor, "evidence_class": evidence_class,
                "depends_on": [record_ref(inputs[key]) for key in ("hypothesis", "data")]}
        prior = current_artifacts(records).get("analysis")
        body["supersedes"] = record_ref(prior) if prior else None
        try:
            if method == "fixture":
                body["result"] = run_fixture()
            elif method == "camels-run":
                body["result"] = camels_pilot.run(store.directory, inputs["data"]["payload"]["content"])
            else:
                body["result"] = variable_stars_pilot.run(store.directory, inputs["data"]["payload"]["content"])
        except (FixtureError, camels_kr.PilotError, variable_stars.PilotError, OSError, LabError) as error:
            # Commit the failed attempt; the operator may inspect it and deliberately retry.
            body.update(status="failed", error=str(error)[:500])
            status = "changes_requested"
        else:
            body["status"] = "succeeded"
            status = "review_pending"
        return {"status": status}, [{"kind": "run", "payload": body}]

    return store.mutate(id, revision, request_id, method, {"actor": actor}, apply)


def reserved_evaluation_blocker(project: dict, records: list[dict]) -> str | None:
    """Explain why a reserved-gauge evaluation is not allowed now, or return None. Reads no file."""
    if project["status"] in ("paused", "rejected"):
        return "reopen this stage with a reason before continuing"
    run = accepted_inputs(records).get("analysis")
    result = (run or {}).get("payload", {}).get("result") or {}
    if (run is None or run["kind"] != "run" or run["payload"].get("status") != "succeeded"
            or run["payload"].get("evidence_class") != "development_estimate"
            or (result.get("method") or {}).get("id") != evidence.CAMELS_METHOD_ID):
        return "a reserved evaluation requires an accepted G4 CAMELS-KR development run"
    if result["method"].get("sha256") != camels_kr.method_identity()["sha256"]:
        return "the installed CAMELS-KR method differs from the frozen development run; review a new run first"
    spent = next((r for r in records if r["kind"] == "reserved_evaluation"
                  and r["payload"].get("status") == "succeeded"), None)
    if spent is not None:
        return (f"the reserved gauge holdout was already evaluated in this project (record {spent['id']}); "
                "a second evaluation is refused")
    return None


def camels_evaluate_reserved(store: Store, id: str, revision: int, request_id: str, actor: str, *,
                             confirm_reserved_once: bool, reserved_sha256: str | None = None) -> dict:
    """Score the frozen, accepted development predictors once on the separately prepared reserved gauge.

    The G4 development run is never modified. A failed attempt is recorded and may be retried; a
    succeeded evaluation spends the holdout for this project.
    """
    validate_text(actor, "actor", 120)
    if confirm_reserved_once is not True:
        raise LabError("confirm that the reserved gauge is evaluated once with the frozen development predictors")
    if reserved_sha256 is not None and (not isinstance(reserved_sha256, str)
                                        or not re.fullmatch(SHA256_PATTERN, reserved_sha256)):
        raise LabError("reserved_sha256 must be a lowercase SHA-256")

    def apply(project, records):
        blocker = reserved_evaluation_blocker(project, records)
        if blocker:
            raise LabError(blocker)
        accepted = accepted_inputs(records)
        camels_pilot.validate_inputs(project, accepted)
        prepared = camels_pilot.prepared_reserved(store.directory)
        if reserved_sha256 is not None:
            if reserved_sha256 not in prepared:
                raise LabError("prepare this reserved gauge digest with camels-prepare-reserved first")
            digest = reserved_sha256
        elif len(prepared) == 1:
            digest = prepared[0]
        else:
            raise LabError("prepare the reserved gauge with camels-prepare-reserved first" if not prepared
                           else "several reserved gauge files are prepared; choose one by SHA-256")
        run = accepted["analysis"]
        body = {"actor": actor, "evidence_class": "independent_evaluation", "development_run": record_ref(run),
                "depends_on": [record_ref(accepted[key]) for key in ("hypothesis", "data")],
                "confirm_reserved_once": True, "reserved_sha256": digest,
                "prior_failed_attempts": [r["id"] for r in records if r["kind"] == "reserved_evaluation"],
                "lab_prior_uses": _lab_reserved_uses(store, project["id"], digest)}
        try:
            body["result"] = camels_pilot.evaluate_reserved(store.directory, run["payload"]["result"], digest)
        except (camels_kr.PilotError, OSError, LabError) as error:
            body.update(status="failed", error=str(error)[:500])
        else:
            body["status"] = "succeeded"
        return _clear_approval(project), [{"kind": "reserved_evaluation", "payload": body}]

    params = {"actor": actor, "confirm_reserved_once": True, "reserved_sha256": reserved_sha256}
    return store.mutate(id, revision, request_id, "camels_evaluate_reserved", params, apply)


def variable_stars_reserved_evaluation_blocker(project: dict, records: list[dict]) -> str | None:
    """Explain why a variable-star reserved evaluation is not allowed now, or return None."""
    if project["status"] in ("paused", "rejected"):
        return "reopen this stage with a reason before continuing"
    run = accepted_inputs(records).get("analysis")
    result = (run or {}).get("payload", {}).get("result") or {}
    if (run is None or run["kind"] != "run" or run["payload"].get("status") != "succeeded"
            or run["payload"].get("evidence_class") != "development_estimate"
            or (result.get("method") or {}).get("id") != evidence.VARIABLE_STARS_METHOD_ID):
        return "a reserved evaluation requires an accepted G4 variable-star development run"
    if result["method"].get("sha256") != variable_stars.method_identity()["sha256"]:
        return "the installed variable-star method differs from the frozen development run; review a new run first"
    spent = next((r for r in records if r["kind"] == "reserved_evaluation"
                  and r["payload"].get("status") == "succeeded"), None)
    if spent is not None:
        return (f"the reserved sample holdout was already evaluated in this project (record {spent['id']}); "
                "a second evaluation is refused")
    return None


def variable_stars_evaluate_reserved(store: Store, id: str, revision: int, request_id: str, actor: str, *,
                                     confirm_reserved_once: bool, reserved_sha256: str | None = None) -> dict:
    """Apply the frozen version 1 variable-star decision rule once to a prepared reserved sample."""
    validate_text(actor, "actor", 120)
    if confirm_reserved_once is not True:
        raise LabError("confirm that the reserved sample is evaluated once with the frozen development rule")
    if reserved_sha256 is not None and (not isinstance(reserved_sha256, str)
                                        or not re.fullmatch(SHA256_PATTERN, reserved_sha256)):
        raise LabError("reserved_sha256 must be a lowercase SHA-256")

    def apply(project, records):
        blocker = variable_stars_reserved_evaluation_blocker(project, records)
        if blocker:
            raise LabError(blocker)
        accepted = accepted_inputs(records)
        variable_stars_pilot.validate_inputs(project, accepted)
        prepared = variable_stars_pilot.prepared_reserved(store.directory)
        if reserved_sha256 is not None:
            if reserved_sha256 not in prepared:
                raise LabError("prepare this reserved sample digest with stars-prepare-reserved first")
            digest = reserved_sha256
        elif len(prepared) == 1:
            digest = prepared[0]
        else:
            raise LabError("prepare the reserved sample with stars-prepare-reserved first" if not prepared
                           else "several reserved sample files are prepared; choose one by SHA-256")
        run = accepted["analysis"]
        frozen = variable_stars_pilot.frozen_development_params(run["payload"]["result"])
        body = {"actor": actor, "evidence_class": "independent_evaluation", "development_run": record_ref(run),
                "depends_on": [record_ref(accepted[key]) for key in ("hypothesis", "data")],
                "confirm_reserved_once": True, "reserved_sha256": digest,
                "prior_failed_attempts": [r["id"] for r in records if r["kind"] == "reserved_evaluation"],
                "lab_prior_uses": _lab_reserved_uses(store, project["id"], digest)}
        try:
            body["result"] = variable_stars_pilot.run_reserved(
                store.directory, accepted["data"]["payload"]["content"],
                reserved_sha256=digest, frozen_params=frozen,
            )
        except (variable_stars.PilotError, OSError, LabError) as error:
            body.update(status="failed", error=str(error)[:500])
        else:
            body["status"] = "succeeded"
        return _clear_approval(project), [{"kind": "reserved_evaluation", "payload": body}]

    params = {"actor": actor, "confirm_reserved_once": True, "reserved_sha256": reserved_sha256}
    return store.mutate(id, revision, request_id, "variable_stars_evaluate_reserved", params, apply)


def reserved_evaluation_summary(store: Store, id: str, revision: int) -> dict:
    """Identify the reserved evaluation written at a revision, so callers can report a failed attempt."""
    record = next((r for r in reversed(store.records(id))
                   if r["kind"] == "reserved_evaluation" and r["revision"] == revision), None)
    return {"id": record["id"] if record else None,
            "status": record["payload"]["status"] if record else "unknown",
            "error": record["payload"].get("error") if record else None}


def _lab_reserved_uses(store: Store, project_id: str, digest: str) -> list[dict]:
    """Disclose succeeded evaluations of the same reserved bytes in other projects of this lab."""
    uses = []
    for other in store.projects():
        if other["id"] == project_id:
            continue
        for record in store.records(other["id"]):
            body = record["payload"]
            if (record["kind"] == "reserved_evaluation" and body.get("status") == "succeeded"
                    and body.get("reserved_sha256") == digest):
                uses.append({"project_id": other["id"], "record_id": record["id"]})
    return uses


def _release_contents(project: dict, records: list[dict]) -> dict:
    inputs = _ready_inputs(project, records)
    if project["stage"] != "ready" or set(inputs) != ARTIFACT_KINDS.keys():
        raise LabError("a local release requires all seven current gate decisions")
    run = inputs["analysis"]
    if run["kind"] != "run" or run["payload"].get("status") != "succeeded":
        raise LabError("a local release requires an accepted successful analysis run")
    decisions = _state(records)[1]
    # Copy only active, explicitly reviewed artifacts. Exclude project metadata, origin,
    # discarded revisions, private audit history and model suggestions.
    stages = {key: {"artifact": inputs[key], "decision": decisions[key]} for key in ARTIFACT_KINDS}
    if run["payload"]["evidence_class"] == "demo":
        return {"schema_version": 1, "kind": "synthetic_software_walkthrough", "scope": "local_export_only",
                "evidence_class": "demo", "empirical_outcome": "not_evaluated",
                "limitations": "Only a software fixture was evaluated. No independent empirical result.",
                "reproduction": verification_instructions(), "stages": stages}
    return _empirical_contents(records, inputs, stages)


def _empirical_contents(records: list[dict], inputs: dict, stages: dict) -> dict:
    """A reviewed observational study, labeled exactly as recorded, including negative outcomes.

    The contents are a pure function of the journal so that the approval digest can be recomputed.
    Every reproduction and reserved evaluation is disclosed, including historical and failed ones.
    """
    reproductions = [r for r in records if r["kind"] == "reproduction_report"]
    reserved = [r for r in records if r["kind"] == "reserved_evaluation"]
    claims = evidence.normalize_claims(inputs["manuscript"])
    included = {r["id"] for r in (*inputs.values(), *reproductions, *reserved)}
    by_id = {r["id"]: r for r in records}
    cited = [by_id[rid] for rid in evidence.claim_record_ids(claims) if rid not in included]
    gate = stages["validation"]["decision"]["payload"]
    return {
        "schema_version": 1, "kind": EMPIRICAL_KIND, "scope": "local_export_only",
        "evidence_class": inputs["analysis"]["payload"]["evidence_class"],
        "evidence_level": evidence.evidence_level(current_artifacts(records), inputs, records),
        "outcome": gate["outcome"], "outcome_scope": gate["outcome_scope"], "claims": claims,
        "reproductions": reproductions, "reserved_evaluations": reserved, "evidence_records": cited,
        "external_review": "not_obtained", "publication": "not_published",
        "limitations": empirical_limitations(stages),
        "reproduction": empirical_verification_instructions(), "stages": stages,
    }


def release_kind(project: dict, records: list[dict]) -> str:
    """Name the bundle an export approval would cover, or raise the reason it is unavailable."""
    return _release_contents(project, records)["kind"]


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
        if bundle["kind"] == EMPIRICAL_KIND:
            body["bundle_kind"] = EMPIRICAL_KIND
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
