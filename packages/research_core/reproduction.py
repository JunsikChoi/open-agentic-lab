"""Offline verification of a local export bundle supplied as untrusted JSON.

A synthetic walkthrough is checked and its fixture is repeated. An empirical local bundle is checked
structurally: every record digest, the gate chain, the approval digest and every derived label are
recomputed from the bundled records. Re-executing an empirical analysis requires the operator's
verified source bytes and is not performed here.
"""
import hashlib
from collections.abc import Callable
from datetime import datetime

from workers.fixture import FixtureError, run_fixture

from . import evidence
from .protocol import (
    ARTIFACT_KINDS, OUTCOMES, REPRODUCTION_FIELDS, REPRODUCTION_OUTCOMES, STAGES, evidence_record_error,
    json_digest, record_ref, validate_content, validate_fixture_inputs, validate_reproduction, validate_text,
)
from .store import LabError

Check = Callable[[bool, str], None]
EMPIRICAL_KIND = "empirical_local_bundle"
EMPIRICAL_NOTICE = ("Local export only. Not externally reviewed, registered or published. The evidence level is "
                    "derived from recorded local decisions and operator-recorded verification records; this "
                    "framework does not independently confirm them.")
EMPIRICAL_FIELDS = {"schema_version", "kind", "scope", "evidence_class", "evidence_level", "outcome",
                    "outcome_scope", "claims", "reproductions", "reserved_evaluations", "evidence_records",
                    "external_review", "publication", "limitations", "reproduction", "stages"}


def verification_instructions() -> dict:
    return {
        "command": "python3 -c 'import json; from workers.fixture import run_fixture; "
                   "print(json.dumps(run_fixture(), indent=2))'",
        "verify_command": "python3 -m apps.cli verify-export --input BUNDLE.json",
        "source": "https://github.com/JunsikChoi/open-agentic-lab",
        "instructions": "Use a trusted local framework checkout. Compare dataset_sha256, method.sha256, "
                        "row_count and metrics against contents.stages.analysis.artifact.payload.result. "
                        "The verifier recomputes record digests and checks the exact gate and approval references.",
    }


def empirical_verification_instructions() -> dict:
    return {
        "verify_command": "python3 -m apps.cli verify-export --input BUNDLE.json",
        "source": "https://github.com/JunsikChoi/open-agentic-lab",
        "instructions": "The verifier recomputes every record digest, the G1–G7 chain, the approval digest, "
                        "the evidence level, the validation outcome and the claim list from the bundled "
                        "records. It does not re-execute the analysis. To repeat it, obtain the source bytes "
                        "whose SHA-256 equals contents.stages.data.artifact.payload.content.sha256 under its "
                        "license, then run the method identified in the analysis record from a trusted "
                        "framework checkout whose method SHA-256 matches.",
    }


def _check(condition: bool, label: str) -> None:
    if not condition:
        raise LabError(f"invalid synthetic bundle: {label}")


_synthetic_check = _check


def _empirical_check(condition: bool, label: str) -> None:
    if not condition:
        raise LabError(f"invalid empirical bundle: {label}")


def _record(record: dict, kind: str, project_id: str, used_ids: set, _check: Check = _check) -> None:
    _check(set(record) == {"id", "sha256", "created_at", "project_id", "revision", "kind", "payload"},
           "unexpected record fields")
    _check(record["kind"] == kind and record["project_id"] == project_id, "record ownership or kind")
    record_id = record["id"]
    _check(isinstance(record_id, str) and 0 < len(record_id) <= 128 and record_id not in used_ids, "record ID")
    used_ids.add(record_id)
    _check(type(record["revision"]) is int and record["revision"] > 0, "record revision")
    _check(datetime.fromisoformat(record["created_at"]).tzinfo is not None, "timestamp lacks time zone")
    _check(isinstance(record["payload"], dict) and json_digest(record["payload"]) == record["sha256"],
           "record payload digest")
    validate_text(record["payload"].get("actor"), "actor", 120)


def _verify_stages(contents: dict, approval: dict, *, synthetic: bool) -> dict:
    _check = _synthetic_check if synthetic else _empirical_check
    stages = contents["stages"]
    _check(set(stages) == set(ARTIFACT_KINDS), "exactly seven reviewed stages required")
    project_id = approval["project_id"]
    _check(isinstance(project_id, str) and project_id.strip(), "project ID")
    used_ids = set()
    _record(approval, "export_approval", project_id, used_ids, _check)
    permit = approval["payload"]
    validate_text(permit["rationale"], "approval rationale")
    _check(type(permit["content_revision"]) is int and type(permit["approved_revision"]) is int, "approval revision")
    _check(permit["scope"] == "local_export_only" and permit["rights_checked"] is True, "local approval scope")
    _check(permit["approved_revision"] == approval["revision"] == permit["content_revision"] + 1,
           "approval revision")
    _check(json_digest(contents) == permit["bundle_sha256"], "approved bundle digest")

    refs, inputs = {}, {}
    last_gate_revision = 0
    for index, stage in enumerate(ARTIFACT_KINDS):
        entry = stages[stage]
        _check(set(entry) == {"artifact", "decision"}, "stage entry")
        artifact, decision = entry["artifact"], entry["decision"]
        _record(artifact, "run" if stage == "analysis" else "artifact", project_id, used_ids, _check)
        _record(decision, "gate_decision", project_id, used_ids, _check)
        body, gate = artifact["payload"], decision["payload"]
        _check(last_gate_revision < artifact["revision"] < decision["revision"], "out-of-order records")
        last_gate_revision = decision["revision"]
        _check(body["stage"] == stage and gate["from_stage"] == stage == gate["stage"], "stage binding")
        validate_text(gate["rationale"], "review rationale")
        _check(type(gate["expected_revision"]) is int, "expected revision")
        _check(gate["expected_revision"] == decision["revision"] - 1 and gate["gate"] == f"G{index + 1}"
               and gate["decision"] == "accepted" and gate["to_stage"] == STAGES[index + 1], "gate binding")
        _check(gate["artifact"] == record_ref(artifact), "gate artifact digest")
        _check(gate["outcome"] in OUTCOMES and (stage == "validation" or gate["outcome"] == "not_evaluated"),
               "outcome scope")
        if synthetic:
            _check(gate["outcome_scope"] == ("illustrative" if body["evidence_class"] == "demo" else "not_evaluated"),
                   "illustrative outcome label")
        else:
            development = (gate["outcome"] != "not_evaluated"
                           and inputs["analysis"]["payload"]["evidence_class"] == "development_estimate")
            _check(gate["outcome_scope"] == ("exploratory_development" if development else "not_evaluated"),
                   "outcome scope label")
        parents = [refs["hypothesis"], refs["data"]] if stage == "analysis" else list(refs.values())
        _check(body["depends_on"] == parents, "input lineage")
        if stage == "analysis":
            if synthetic:
                validate_fixture_inputs(inputs)
            else:
                _verify_empirical_run(body, inputs)
            _check(body["status"] == "succeeded", "analysis status")
        else:
            _check(body["artifact_kind"] == ARTIFACT_KINDS[stage] and isinstance(body["content"], dict),
                   "artifact kind")
            validate_content(stage, body["content"], inputs)
        if synthetic and index >= STAGES.index("data"):
            _check(body["evidence_class"] == "demo", "synthetic lineage label")
        elif not synthetic:
            _check(body["evidence_class"] != "demo", "empirical lineage label")
        if stage == "manuscript":
            _check(body["claim_basis"] == refs[body["content"]["basis_stage"]], "manuscript claim basis")
            _check(hashlib.sha256(body["content"]["draft"].encode()).hexdigest() == permit["draft_sha256"],
                   "manuscript text digest")
        inputs[stage] = artifact
        refs[stage] = record_ref(artifact)
    _check(last_gate_revision <= permit["content_revision"] and permit["draft"] == refs["manuscript"],
           "approved review and manuscript binding")
    run = stages["analysis"]["artifact"]["payload"]["result"]
    context = {"run": run, "inputs": inputs, "refs": refs, "used_ids": used_ids, "project_id": project_id,
               "permit": permit}
    if not synthetic:
        return context
    data = stages["data"]["artifact"]["payload"]["content"]
    protocol = stages["hypothesis"]["artifact"]["payload"]["content"]
    _check(data["kind"] == "demo" and data["observation_type"] == "simulated"
           and data["sha256"] == run["dataset_sha256"] and data["identifier"] == run["manifest"]["identifier"],
           "frozen dataset identity")
    _check(protocol["study_type"] == "illustrative" and protocol["method_id"] == run["method"]["id"]
           and protocol["method_version"] == run["method"]["version"], "frozen method identity")
    return context


def _verify_empirical_run(body: dict, inputs: dict) -> None:
    result = body["result"]
    data = inputs["data"]["payload"]["content"]
    protocol = inputs["hypothesis"]["payload"]["content"]
    method = result["method"]
    ec = body.get("evidence_class")
    _empirical_check(
        isinstance(ec, str) and bool(ec.strip()) and ec not in ("demo", "model_suggestion", "human_record")
        and result["evidence_class"] == ec,
        "analysis evidence class",
    )
    _empirical_check(data["kind"] == "public" and data["observation_type"] == "observed"
                     and data["sha256"] == result["dataset_sha256"], "frozen dataset identity")
    _empirical_check(protocol["study_type"] != "illustrative" and protocol["method_id"] == method["id"],
                     "frozen method identity")
    if method["id"] in evidence.EMPIRICAL_PILOT_METHODS:
        _empirical_check(protocol["method_version"] == f'{method["version"]}+sha256.{method["sha256"]}',
                         "frozen method digest")


def empirical_limitations(stages: dict) -> list[str]:
    """Mandatory limitations carried into every empirical bundle, derived from reviewed records."""
    items = [stages[stage]["artifact"]["payload"]["content"]["limitations"]
             for stage in ("validation", "manuscript", "review")]
    result = stages["analysis"]["artifact"]["payload"]["result"]
    items.extend(text for text in result.get("limitations") or () if isinstance(text, str))
    return [*items, EMPIRICAL_NOTICE]


def _verify_empirical(bundle: dict) -> dict:
    contents = bundle["contents"]
    check = _empirical_check
    check(set(contents) == EMPIRICAL_FIELDS, "contents fields")
    check(type(contents["schema_version"]) is int and contents["schema_version"] == 1
          and contents["kind"] == EMPIRICAL_KIND and contents["scope"] == "local_export_only"
          and contents["external_review"] == "not_obtained" and contents["publication"] == "not_published",
          "scope and schema version")
    check(contents["reproduction"] == empirical_verification_instructions(), "unknown reproduction instructions")
    context = _verify_stages(contents, bundle["approval"], synthetic=False)
    permit, project_id, used_ids = context["permit"], context["project_id"], context["used_ids"]
    check(permit.get("bundle_kind") == EMPIRICAL_KIND, "approval bundle kind")
    stages = contents["stages"]
    run_record = stages["analysis"]["artifact"]

    extras = []
    for field, kinds in (("reproductions", {"reproduction_report"}),
                         ("reserved_evaluations", {"reserved_evaluation"}), ("evidence_records", None)):
        check(isinstance(contents[field], list), f"{field} list")
        for record in contents[field]:
            kind = record.get("kind") if isinstance(record, dict) else None
            if kinds is not None:
                valid_kind = isinstance(kind, str) and kind in kinds
            else:
                valid_kind = (
                    isinstance(kind, str)
                    and kind not in ("reproduction_report", "reserved_evaluation")
                    and evidence_record_error(record) is None
                )
            check(valid_kind, f"{field} record kind")
            _record(record, kind, project_id, used_ids, check)
            check(record["revision"] <= permit["content_revision"], f"{field} record revision")
            extras.append(record)
    run_dataset_sha = (run_record["payload"].get("result") or {}).get("dataset_sha256")
    stored_repro_keys = REPRODUCTION_FIELDS - {"analysis_record_id"}
    for record in contents["reproductions"]:
        body = record["payload"]
        analysis_ref = body.get("analysis")
        check(isinstance(analysis_ref, dict) and isinstance(analysis_ref.get("id"), str)
              and body.get("outcome") in REPRODUCTION_OUTCOMES
              and type(body.get("independent_data")) is bool, "reproduction fields")
        check(all(key in body for key in stored_repro_keys), "reproduction required fields")
        validate_reproduction({**{key: body[key] for key in stored_repro_keys},
                               "analysis_record_id": analysis_ref["id"]})
        if analysis_ref == record_ref(run_record):
            check(not (body["independent_data"] and body["dataset_sha256"] == run_dataset_sha),
                  "independent reproduction cannot reuse the original dataset SHA-256")
    for record in contents["reserved_evaluations"]:
        body = record["payload"]
        check(body["status"] in ("succeeded", "failed") and body["evidence_class"] == "independent_evaluation"
              and isinstance(body["development_run"], dict), "reserved evaluation fields")

    accepted = {stage: stages[stage]["artifact"] for stage in ARTIFACT_KINDS}
    verification_records = [*contents["reproductions"], *contents["reserved_evaluations"]]
    level = evidence.evidence_level(accepted, accepted, verification_records)
    check(contents["evidence_level"] == level, "evidence level differs from the bundled records")
    check(contents["evidence_class"] == run_record["payload"]["evidence_class"], "evidence class")
    gate = stages["validation"]["decision"]["payload"]
    check(contents["outcome"] == gate["outcome"] and contents["outcome_scope"] == gate["outcome_scope"],
          "validation outcome differs from the G5 decision")
    manuscript = accepted["manuscript"]
    claims = evidence.normalize_claims(manuscript)
    check(contents["claims"] == claims, "claims differ from the manuscript")
    check(contents["limitations"] == empirical_limitations(stages), "mandatory limitations")

    bundled = {record["id"]: record for record in (*accepted.values(), *extras)}
    cited = evidence.claim_record_ids(claims)
    check(all(rid in bundled for rid in cited), "a claim cites a record outside the bundle")
    included = {r["id"] for r in (*accepted.values(), *contents["reproductions"], *contents["reserved_evaluations"])}
    check([r["id"] for r in contents["evidence_records"]] == [rid for rid in cited if rid not in included],
          "evidence records must be exactly the cited records not bundled elsewhere")
    body = manuscript["payload"]
    if "claims" in body["content"]:
        refs = body["claim_refs"]
        check(isinstance(refs, list) and [r["claim_id"] for r in refs] == [c["id"] for c in claims],
              "claim references")
        for ref, claim in zip(refs, claims):
            for relation, key in (("supports", "evidence_ids"), ("contradicts", "counter_evidence_ids")):
                expected = [record_ref(bundled[rid]) for rid in claim[key]]
                check(ref[relation] == expected, "claim reference digest")

    result = run_record["payload"]["result"]
    return {
        "verified": True, "scope": EMPIRICAL_KIND, "verification": "structure_and_digests",
        "re_executed": False,
        "re_execution_note": "Empirical data were not re-executed. Repeating the analysis requires the "
                             "operator's verified source bytes for the recorded dataset SHA-256.",
        "evidence_class": contents["evidence_class"], "evidence_level": level["level"],
        "evidence_code": level["code"], "outcome": contents["outcome"], "outcome_scope": contents["outcome_scope"],
        "dataset_sha256": result["dataset_sha256"], "method_sha256": result["method"]["sha256"],
        "metrics": result.get("metrics"), "claims": len(claims), "reproductions": len(contents["reproductions"]),
        "reserved_evaluations": len(contents["reserved_evaluations"]),
    }


def verify_bundle(bundle: dict) -> dict:
    """Check the declared graph and repeat only the installed, reviewed fixture."""
    try:
        _check(set(bundle) == {"contents", "approval"}, "envelope")
        contents = bundle["contents"]
        if isinstance(contents, dict) and contents.get("kind") == EMPIRICAL_KIND:
            return _verify_empirical(bundle)
        _check(set(contents) == {"schema_version", "kind", "scope", "evidence_class", "empirical_outcome",
                                 "limitations", "reproduction", "stages"}, "contents fields")
        validate_text(contents["limitations"], "walkthrough limitations")
        _check(type(contents["schema_version"]) is int and contents["schema_version"] == 1 and contents["kind"] == "synthetic_software_walkthrough"
               and contents["scope"] == "local_export_only" and contents["evidence_class"] == "demo"
               and contents["empirical_outcome"] == "not_evaluated", "scope and schema version")
        _check(contents["reproduction"] == verification_instructions(), "unknown reproduction instructions")
        original = _verify_stages(contents, bundle["approval"], synthetic=True)["run"]
        actual = run_fixture()
        expected_fields = set(actual) - {"environment"}
        _check(set(original) == set(actual), "result fields")
        _check(isinstance(original["environment"], dict) and set(original["environment"]) == set(actual["environment"])
               and all(isinstance(v, str) and v.strip() for v in original["environment"].values()),
               "recorded environment")
        for field in expected_fields:
            _check(json_digest({"value": original[field]}) == json_digest({"value": actual[field]}),
                   f"fixture rerun differs in {field}")
    except LabError:
        raise
    except FixtureError as exc:
        raise LabError(f"could not reproduce the installed synthetic fixture: {exc}") from exc
    except (KeyError, TypeError, ValueError, AttributeError, UnicodeError, RecursionError, OverflowError) as exc:
        kind = bundle.get("contents", {}).get("kind") if isinstance(bundle, dict) and isinstance(
            bundle.get("contents"), dict) else None
        raise LabError("malformed empirical bundle" if kind == EMPIRICAL_KIND else "malformed synthetic bundle") from exc
    return {"verified": True, "scope": "synthetic_software_walkthrough",
            "dataset_sha256": actual["dataset_sha256"], "method_sha256": actual["method"]["sha256"],
            "row_count": actual["row_count"], "metrics": actual["metrics"],
            "environment_match": original["environment"] == actual["environment"]}
