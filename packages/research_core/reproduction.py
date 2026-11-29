"""Offline verification of a synthetic walkthrough supplied as untrusted JSON."""
import hashlib
from datetime import datetime

from workers.fixture import FixtureError, run_fixture

from .protocol import (
    ARTIFACT_KINDS, OUTCOMES, STAGES, json_digest, record_ref,
    validate_content, validate_fixture_inputs, validate_text,
)
from .store import LabError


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


def _check(condition: bool, label: str) -> None:
    if not condition:
        raise LabError(f"invalid synthetic bundle: {label}")


def _record(record: dict, kind: str, project_id: str, used_ids: set) -> None:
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


def _verify_chain(contents: dict, approval: dict) -> dict:
    stages = contents["stages"]
    _check(set(stages) == set(ARTIFACT_KINDS), "exactly seven reviewed stages required")
    project_id = approval["project_id"]
    _check(isinstance(project_id, str) and project_id.strip(), "project ID")
    used_ids = set()
    _record(approval, "export_approval", project_id, used_ids)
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
        _record(artifact, "run" if stage == "analysis" else "artifact", project_id, used_ids)
        _record(decision, "gate_decision", project_id, used_ids)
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
        _check(gate["outcome_scope"] == ("illustrative" if body["evidence_class"] == "demo" else "not_evaluated"),
               "illustrative outcome label")
        parents = [refs["hypothesis"], refs["data"]] if stage == "analysis" else list(refs.values())
        _check(body["depends_on"] == parents, "input lineage")
        if stage == "analysis":
            validate_fixture_inputs(inputs)
            _check(body["status"] == "succeeded", "analysis status")
        else:
            _check(body["artifact_kind"] == ARTIFACT_KINDS[stage] and isinstance(body["content"], dict),
                   "artifact kind")
            validate_content(stage, body["content"], inputs)
        if index >= STAGES.index("data"):
            _check(body["evidence_class"] == "demo", "synthetic lineage label")
        if stage == "manuscript":
            _check(body["claim_basis"] == refs[body["content"]["basis_stage"]], "manuscript claim basis")
            _check(hashlib.sha256(body["content"]["draft"].encode()).hexdigest() == permit["draft_sha256"],
                   "manuscript text digest")
        inputs[stage] = artifact
        refs[stage] = record_ref(artifact)
    _check(last_gate_revision <= permit["content_revision"] and permit["draft"] == refs["manuscript"],
           "approved review and manuscript binding")
    run = stages["analysis"]["artifact"]["payload"]["result"]
    data = stages["data"]["artifact"]["payload"]["content"]
    protocol = stages["hypothesis"]["artifact"]["payload"]["content"]
    _check(data["kind"] == "demo" and data["observation_type"] == "simulated"
           and data["sha256"] == run["dataset_sha256"] and data["identifier"] == run["manifest"]["identifier"],
           "frozen dataset identity")
    _check(protocol["study_type"] == "illustrative" and protocol["method_id"] == run["method"]["id"]
           and protocol["method_version"] == run["method"]["version"], "frozen method identity")
    return run


def verify_bundle(bundle: dict) -> dict:
    """Check the declared graph and repeat only the installed, reviewed fixture."""
    try:
        _check(set(bundle) == {"contents", "approval"}, "envelope")
        contents = bundle["contents"]
        _check(set(contents) == {"schema_version", "kind", "scope", "evidence_class", "empirical_outcome",
                                 "limitations", "reproduction", "stages"}, "contents fields")
        validate_text(contents["limitations"], "walkthrough limitations")
        _check(type(contents["schema_version"]) is int and contents["schema_version"] == 1 and contents["kind"] == "synthetic_software_walkthrough"
               and contents["scope"] == "local_export_only" and contents["evidence_class"] == "demo"
               and contents["empirical_outcome"] == "not_evaluated", "scope and schema version")
        _check(contents["reproduction"] == verification_instructions(), "unknown reproduction instructions")
        original = _verify_chain(contents, bundle["approval"])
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
        raise LabError("malformed synthetic bundle") from exc
    return {"verified": True, "scope": "synthetic_software_walkthrough",
            "dataset_sha256": actual["dataset_sha256"], "method_sha256": actual["method"]["sha256"],
            "row_count": actual["row_count"], "metrics": actual["metrics"],
            "environment_match": original["environment"] == actual["environment"]}
