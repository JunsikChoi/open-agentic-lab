"""Shared local protocol vocabulary and immutable record references."""
import hashlib
import json
import math
import re
from datetime import date
from urllib.parse import urlsplit

from .store import LabError

ARTIFACT_KINDS = {
    "literature": "source_ledger", "hypothesis": "study_protocol",
    "data": "dataset_manifest", "analysis": "analysis_record",
    "validation": "validation_report", "manuscript": "manuscript", "review": "review_record",
}
STAGES = (*ARTIFACT_KINDS, "ready")
OUTCOMES = ("supportive", "contradictory", "null", "inconclusive", "not_evaluated")
CLAIM_TYPES = ("descriptive", "predictive", "causal", "novelty", "methodological")
CLAIM_STATUSES = ("supported", "qualified", "contradicted", "insufficient")
CLAIM_FIELDS = {"id", "text", "claim_type", "evidence_ids", "counter_evidence_ids", "status", "limitations"}
MAX_CLAIMS = 200
MAX_CLAIM_REFS = 200
# A claim may cite reviewed stage documents, computations and recorded reproductions or evaluations.
# Model suggestions, gate decisions and other drafts are not evidence (AGENTS.md).
EVIDENCE_STAGES = ("literature", "hypothesis", "data", "analysis", "validation")
REPRODUCTION_OUTCOMES = ("reproduced", "partially_reproduced", "failed", "contradictory")
REPRODUCTION_FIELDS = {"reproducer", "analysis_record_id", "method_sha256", "dataset_sha256",
                       "independent_data", "outcome", "metrics", "notes"}
SHA256_PATTERN = "[0-9a-f]{64}"


def record_ref(record: dict) -> dict:
    return {"id": record["id"], "sha256": record["sha256"]}


def json_digest(data: dict) -> str:
    encoded = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    return hashlib.sha256(encoded.encode()).hexdigest()


DEMO_SHA256 = "efc7402c4a4aa2f6eaa72220b913f37c308816dd489b04db9594895b5ba15d7b"

# Human-editable examples. Reading a template never submits or approves it.
EXAMPLE_INPUTS = {
    "literature": {
        "citation": "Open Agentic Lab, bundled synthetic comparison fixture v1",
        "location": "examples/demo.csv, header and 10 data rows",
        "source_version": DEMO_SHA256,
        "limitations": "Invented values for software testing; no observational study or novelty search.",
    },
    "hypothesis": {
        "hypothesis": "On the ten fixed tutorial rows, prediction MAE is lower than baseline MAE.",
        "falsifier": "Prediction MAE is at least the baseline MAE.",
        "alternative": "The constructed values can favor either column.",
        "method_id": "oal.fixture.mae", "method_version": "1", "metric": "MAE",
        "baseline": "baseline column", "units": "dimensionless", "exclusions": "none",
        "evaluation": "All ten synthetic rows; no holdout or tuning.",
        "stopping_rule": "Evaluate the fixed table once.", "study_type": "illustrative",
    },
    "data": {
        "kind": "demo", "identifier": "oal.demo.v1", "version": "1", "sha256": DEMO_SHA256,
        "source": "examples/demo.csv", "provider": "Open Agentic Lab", "accessed_on": "2026-11-28",
        "license": "MIT", "units": "dimensionless", "observation_type": "simulated",
        "window": "The ten fixed rows; no observation dates.", "transformations": "none",
        "partition": "All ten synthetic rows; no holdout.", "quality_limits": "Invented data.",
    },
    "validation": {
        "checks": "Inspect the row count, frozen input digest and two reported errors.",
        "independence": "Same fixed synthetic fixture; no independent population or external review.",
        "limitations": "Only the reviewed arithmetic and workflow are exercised.",
    },
    "manuscript": {
        "draft": "Illustrative methods note. A fixed synthetic table compares two error columns.",
        "claim": "The software reports errors on ten synthetic rows.",
        "basis_stage": "analysis", "limitations": "No empirical inference.",
        "ai_disclosure": "Template supplied by the framework; document actual assistance on revision.",
    },
    "review": {
        "findings": "Example review scope: inspect traceability and synthetic labeling.",
        "independence": "Internal walkthrough; no external peer review.",
        "conflicts": "Document any actual conflicts before accepting.",
        "limitations": "No independent study is presented.",
    },
}


def validate_text(value: object, name: str, limit: int = 4000) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise LabError(f"{name} requires nonblank text up to {limit} characters")
    return value


def finite_number(value: object) -> bool:
    """Accept JSON integers and finite floats; booleans and huge integers are refused."""
    if type(value) is int:
        return abs(value) <= 2**63
    return type(value) is float and math.isfinite(value)


def validate_claims(claims: object) -> None:
    """Check the structure of an optional multi-claim list; workflow resolves the record IDs."""
    if not isinstance(claims, list) or not 1 <= len(claims) <= MAX_CLAIMS:
        raise LabError(f"claims requires a list of 1–{MAX_CLAIMS} claim objects")
    seen = set()
    for claim in claims:
        if not isinstance(claim, dict) or claim.keys() != CLAIM_FIELDS:
            raise LabError(f"each claim requires these fields: {', '.join(sorted(CLAIM_FIELDS))}")
        validate_text(claim["id"], "claim ID", 120)
        if claim["id"] in seen:
            raise LabError(f"duplicate claim ID {claim['id']!r}")
        seen.add(claim["id"])
        validate_text(claim["text"], "claim text")
        validate_text(claim["limitations"], "claim limitations")
        if claim["claim_type"] not in CLAIM_TYPES:
            raise LabError(f"claim_type must be one of {', '.join(CLAIM_TYPES)}")
        if claim["status"] not in CLAIM_STATUSES:
            raise LabError(f"claim status must be one of {', '.join(CLAIM_STATUSES)}")
        for key in ("evidence_ids", "counter_evidence_ids"):
            ids = claim[key]
            if not isinstance(ids, list) or len(ids) > MAX_CLAIM_REFS:
                raise LabError(f"{key} requires a list of at most {MAX_CLAIM_REFS} record IDs")
            for record_id in ids:
                validate_text(record_id, "evidence record ID", 128)
            if len(set(ids)) != len(ids):
                raise LabError(f"{key} of claim {claim['id']!r} repeats a record ID")
        if set(claim["evidence_ids"]).intersection(claim["counter_evidence_ids"]):
            raise LabError(f"claim {claim['id']!r} lists the same record as evidence and counter-evidence")
        # G6 traceability: a supported or qualified claim names its evidence; a contradicted claim names
        # what contradicts it. An insufficient claim may honestly have neither.
        if claim["status"] in ("supported", "qualified") and not claim["evidence_ids"]:
            raise LabError(f"claim {claim['id']!r} is {claim['status']} but lists no evidence_ids")
        if claim["status"] == "contradicted" and not claim["counter_evidence_ids"]:
            raise LabError(f"claim {claim['id']!r} is contradicted but lists no counter_evidence_ids")


def evidence_record_error(record: dict) -> str | None:
    """Explain why a journal record cannot be cited as claim evidence, or return None."""
    kind, body = record["kind"], record["payload"]
    if kind == "artifact":
        return None if body.get("stage") in EVIDENCE_STAGES else "only literature–validation documents"
    if kind == "run":
        return None if body.get("status") == "succeeded" else "a failed computation"
    if kind == "reproduction_report":
        return None
    if kind == "reserved_evaluation":
        return None if body.get("status") == "succeeded" else "a failed evaluation attempt"
    if kind in ("provider_run", "provider_reservation"):
        return "a model suggestion is not evidence"
    if kind == "gate_decision":
        return "a reviewer decision is review metadata, not evidence"
    return f"a {kind} record"


def validate_reproduction(report: object) -> None:
    if not isinstance(report, dict) or report.keys() != REPRODUCTION_FIELDS:
        raise LabError(f"reproduction report requires these fields: {', '.join(sorted(REPRODUCTION_FIELDS))}")
    validate_text(report["reproducer"], "reproducer", 200)
    validate_text(report["analysis_record_id"], "analysis record ID", 128)
    validate_text(report["notes"], "reproduction notes")
    for key in ("method_sha256", "dataset_sha256"):
        if not isinstance(report[key], str) or not re.fullmatch(SHA256_PATTERN, report[key]):
            raise LabError(f"{key} must be a lowercase SHA-256")
    if type(report["independent_data"]) is not bool:
        raise LabError("independent_data must be true or false")
    if report["outcome"] not in REPRODUCTION_OUTCOMES:
        raise LabError(f"reproduction outcome must be one of {', '.join(REPRODUCTION_OUTCOMES)}")
    metrics = report["metrics"]
    if not isinstance(metrics, dict) or len(metrics) > 100:
        raise LabError("metrics requires an object with at most 100 named numbers")
    for name, value in metrics.items():
        validate_text(name, "metric name", 120)
        if not finite_number(value):
            raise LabError(f"metric {name!r} must be a finite number")


def _validate_partition(partition: object) -> None:
    if not isinstance(partition, dict) or set(partition) != {"unit", "development_ids", "evaluation_ids"}:
        raise LabError("confirmatory data require a split with unit, development_ids and evaluation_ids")
    validate_text(partition["unit"], "partition unit", 100)
    for key in ("development_ids", "evaluation_ids"):
        ids = partition[key]
        if not isinstance(ids, list) or not 1 <= len(ids) <= 1000:
            raise LabError(f"{key} requires 1–1000 group identifiers")
        for group in ids:
            validate_text(group, "partition group ID", 120)
        if len(set(ids)) != len(ids):
            raise LabError("partition group IDs must be unique")
    if set(partition["development_ids"]).intersection(partition["evaluation_ids"]):
        raise LabError("development and evaluation groups overlap")


def _validate_manifest(content: dict) -> None:
    if not re.fullmatch("[0-9a-f]{64}", content["sha256"]):
        raise LabError("dataset digest must be a lowercase SHA-256")
    try:
        accessed = date.fromisoformat(content["accessed_on"])
        if accessed.isoformat() != content["accessed_on"]:
            raise ValueError
    except ValueError as error:
        raise LabError("accessed_on requires an ISO YYYY-MM-DD date") from error
    if content["kind"] == "demo":
        if content["observation_type"] != "simulated":
            raise LabError("demo data must have simulated observation type")
        return
    if content["kind"] != "public" or content["observation_type"] != "observed":
        raise LabError("the first public data contract supports documented observations only")
    if content["sha256"] == DEMO_SHA256 or content["identifier"] == "oal.demo.v1":
        raise LabError("the bundled synthetic data must be labeled demo")
    uri = content["source"]
    try:
        source = urlsplit(uri)
        if (source.scheme != "https" or not source.hostname or source.username is not None
                or source.password is not None or source.port == 0 or "\\" in uri
                or re.search(r"[\s\x00-\x1f\x7f]", uri)):
            raise ValueError
    except ValueError as error:
        raise LabError("public dataset requires an HTTPS source reference without credentials") from error


def validate_content(stage: str, content: dict, inputs: dict) -> None:
    if stage not in EXAMPLE_INPUTS:
        raise LabError("this stage does not accept a manually submitted artifact")
    fields = EXAMPLE_INPUTS[stage].keys()
    confirmatory = stage == "data" and inputs["hypothesis"]["payload"]["content"]["study_type"] == "confirmatory"
    required = set(fields)
    if confirmatory:
        required.add("split")
    # A manuscript may add an optional multi-claim list; the single designated claim remains required.
    optional = {"claims"} if stage == "manuscript" and isinstance(content, dict) and "claims" in content else set()
    if not isinstance(content, dict) or content.keys() != required | optional:
        raise LabError(f"{stage} requires these fields: {', '.join(sorted(required))}")
    for key in fields:
        validate_text(content[key], key, 16000 if key == "draft" else 4000)
    if stage == "data":
        _validate_manifest(content)
        if confirmatory:
            if content["kind"] != "public":
                raise LabError("confirmatory data require documented observations")
            _validate_partition(content["split"])
    if stage == "hypothesis" and content["study_type"] not in ("illustrative", "exploratory", "confirmatory"):
        raise LabError("unknown study type")
    if stage == "manuscript" and content["basis_stage"] not in ("analysis", "literature", "validation"):
        raise LabError("claim basis must identify a reviewed analysis, literature or validation artifact")
    if optional:
        validate_claims(content["claims"])


def validate_fixture_inputs(inputs: dict) -> None:
    data = inputs["data"]["payload"]["content"]
    protocol = inputs["hypothesis"]["payload"]["content"]
    if any(data[key] != EXAMPLE_INPUTS["data"][key]
           for key in ("kind", "identifier", "version", "sha256", "source", "units", "license", "partition",
                       "observation_type", "provider", "transformations", "window")):
        raise LabError("approved dataset must match the fixed synthetic fixture and partition")
    if any(protocol[key] != EXAMPLE_INPUTS["hypothesis"][key]
           for key in ("method_id", "method_version", "metric", "units", "study_type", "baseline",
                       "exclusions", "evaluation", "stopping_rule")):
        raise LabError("frozen protocol must match the illustrative MAE method and evaluation")
