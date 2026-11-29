"""Data-only public interchange: versioned problem briefs and sanitized public result manifests.

Every function here reads untrusted JSON and returns plain data. Nothing is executed, fetched,
persisted, or granted: an imported brief carries no tools, credentials, connectivity or domain
permissions, and a public result manifest contains only an explicit allowlist of public-safe fields
built field by field from a verified local empirical export bundle.
"""
from __future__ import annotations

import copy
import hashlib
import ipaddress
import json
import math
import os
import re
import stat
from collections.abc import Mapping
from datetime import date
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from packages.research_core import evidence
from packages.research_core.protocol import CLAIM_STATUSES, CLAIM_TYPES, OUTCOMES, REPRODUCTION_OUTCOMES
from packages.research_core.store import DOMAINS, LabError

from .catalogue import CRITERIA, Candidate, SeedText, candidates

SCHEMA_VERSION = 1
BRIEF_KIND = "public_problem_brief"
IMPORT_KIND = "imported_public_brief"
RESULT_KIND = "public_result_manifest"
EMPIRICAL_BUNDLE = "empirical_local_bundle"
MAX_BRIEF_BYTES = 64 * 1024
MAX_MANIFEST_BYTES = 256 * 1024
MAX_RESULT_FILES = 500

SEED_FIELDS = frozenset(SeedText.__required_keys__) | {"additional_data_urls", "score", "criteria"}
BRIEF_FIELDS = SEED_FIELDS | {"revision", "sha256", "catalogued_on", "schema_version", "kind"}
TEXT_LIMITS = {"id": 64, "title": 300, "question": 2000, "source_id": 200, "source_date": 10, "status": 32,
               "domain": 64}

RESULT_REQUIRED = frozenset({
    "schema_version", "kind", "manifest_id", "domain", "title", "question", "evidence_class", "evidence_level",
    "external_review", "publication", "outcome", "outcome_scope", "method", "dataset", "metrics", "claims",
    "reproductions_summary", "limitations", "ai_disclosure", "bundle_sha256", "rights_statement", "status",
})
RESULT_OPTIONAL = frozenset({"candidate_id", "supersedes_manifest_id", "status_note"})
RESULT_STATUSES = ("active", "corrected", "retracted")
LEVEL_CODES = {"L0_proposed": "L0", "L1_reviewed": "L1", "L2_development": "L2", "L2_empirical": "L2",
               "L3_reproduced": "L3"}
PUBLICATION_STATUSES = ("deposited", "preprint", "submitted", "accepted", "published")
OUTCOME_SCOPES = ("exploratory_development", "not_evaluated")

SLUG = re.compile(r"[a-z][a-z0-9-]{0,63}")
TOKEN = re.compile(r"[a-z][a-z0-9_.-]{0,63}")
METRIC = re.compile(r"[a-z][a-z0-9_]{0,63}")
HEX64 = re.compile(r"[0-9a-f]{64}")
# Markup, script and local-resource payloads are refused rather than escaped or rewritten.
MARKUP = re.compile(r"<[A-Za-z!/?]|&#|&[A-Za-z]+;|javascript\s*:|vbscript\s*:|\bdata:[a-z]+/[a-z0-9.+-]+[;,]"
                    r"|\bfile:/",
                    re.IGNORECASE)
LOCAL_PATH = re.compile(
    r"(?:^|[\s(\[\"'=,;:])(?:~[/\\]|/(?:home|Users|root|tmp|var|private|mnt|media|opt|srv|etc|run)/"
    r"|[A-Za-z]:[\\/]|\\\\[A-Za-z0-9])|\.local/share/open-agentic-lab|OAL_DATA_DIR")
CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def _fail(message: str) -> None:
    raise LabError(message)


def _unique_fields(pairs: list) -> dict:
    result = dict(pairs)
    if len(result) != len(pairs):
        _fail("duplicate field in interchange JSON")
    return result


def _reject_constant(name: str) -> None:
    _fail(f"non-finite number {name} in interchange JSON")


def _load(data: bytes | str | Mapping, limit: int) -> Any:
    """Parse untrusted bytes or text, or detach a mapping by a JSON round trip, within a size bound."""
    if isinstance(data, Mapping):
        try:
            data = json.dumps(data, ensure_ascii=False, allow_nan=False)
        except (TypeError, ValueError) as error:
            raise LabError("interchange data must be plain JSON") from error
    if isinstance(data, str):
        data = data.encode("utf-8")
    if not isinstance(data, bytes):
        _fail("expected JSON bytes, text or an object")
    if len(data) > limit:
        _fail(f"interchange JSON exceeds {limit} bytes")
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=_unique_fields, parse_constant=_reject_constant)
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as error:
        raise LabError("invalid interchange JSON") from error


def _text(value: object, name: str, limit: int = 4000, *, multiline: bool = True) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        _fail(f"{name} requires nonempty text of at most {limit} characters")
    if CONTROL.search(value) or (not multiline and ("\n" in value or "\t" in value)):
        _fail(f"{name} contains control characters")
    if MARKUP.search(value):
        _fail(f"{name} contains markup, script or local-resource content")
    if LOCAL_PATH.search(value):
        _fail(f"{name} contains a private local path; redact it before sharing")
    return value


def _public_link(value: object, name: str) -> str:
    if not isinstance(value, str) or not value or len(value) > 2048 or any(c.isspace() for c in value) \
            or "\\" in value or CONTROL.search(value) or any(c in value for c in "<>\"'`"):
        _fail(f"{name} requires a public HTTPS link")
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError as error:
        raise LabError(f"{name} requires a public HTTPS link") from error
    if (parts.scheme != "https" or not parts.hostname or parts.username is not None
            or parts.password is not None or port == 0 or "@" in parts.netloc):
        _fail(f"{name} requires a public HTTPS link without credentials")
    host = parts.hostname.rstrip(".").lower()
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        if (host == "localhost" or host.endswith((".localhost", ".local", ".internal"))
                or "." not in host):
            _fail(f"{name} requires a public HTTPS host")
    else:
        if (address.is_loopback or address.is_private or address.is_link_local
                or address.is_multicast or address.is_reserved or address.is_unspecified):
            _fail(f"{name} requires a public HTTPS host")
    return value


def _iso_date(value: object, name: str) -> str:
    try:
        if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
            raise ValueError
    except ValueError as error:
        raise LabError(f"{name} requires an ISO YYYY-MM-DD date") from error
    return value


def _sha(value: object, name: str) -> str:
    if not isinstance(value, str) or not HEX64.fullmatch(value):
        _fail(f"{name} must be a lowercase SHA-256")
    return value


def _count(value: object, name: str) -> int:
    if type(value) is not int or value < 0:
        _fail(f"{name} must be a nonnegative integer")
    return value


def canonical_digest(value: object) -> str:
    """SHA-256 of compact, key-sorted UTF-8 JSON with unescaped Unicode (the catalogue convention)."""
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(encoded.encode()).hexdigest()


# --- Problem briefs ---------------------------------------------------------------------------

def public_brief(candidate: Candidate) -> dict:
    """Wrap an installed catalogue candidate in the versioned interchange envelope."""
    return {"schema_version": SCHEMA_VERSION, "kind": BRIEF_KIND, **candidate}


def validate_public_brief(data: bytes | str | Mapping) -> Candidate:
    """Validate an untrusted versioned brief and return the plain candidate record it describes.

    Requires `schema_version: 1`, `kind: public_problem_brief`, exactly the public seed fields plus
    `revision`, `sha256` and `catalogued_on`, a reviewed domain, bounded plain text without markup or
    local paths, HTTPS links without credentials, an ISO year or date, a 0–5 five-criterion rubric whose
    score is 4 × the criterion sum, and a canonical SHA-256 over the seed fields.
    """
    record = _load(data, MAX_BRIEF_BYTES)
    if not isinstance(record, dict):
        _fail("expected a public brief object")
    if record.get("schema_version") != SCHEMA_VERSION or type(record.get("schema_version")) is not int:
        _fail("unsupported public brief schema_version")
    if record.get("kind") != BRIEF_KIND:
        _fail("expected kind public_problem_brief")
    if set(record) != BRIEF_FIELDS:
        unknown = sorted(set(record) - BRIEF_FIELDS)
        missing = sorted(BRIEF_FIELDS - set(record))
        _fail(f"public brief fields differ from the contract (unknown: {unknown}, missing: {missing})")
    for key in SeedText.__required_keys__:
        _text(record[key], key, TEXT_LIMITS.get(key, 4000), multiline=key not in TEXT_LIMITS)
    if not SLUG.fullmatch(record["id"]):
        _fail("brief id must be a lowercase slug")
    if record["domain"] not in DOMAINS:
        _fail("brief domain is outside the reviewed benign research domains")
    if record["status"] != "candidate":
        _fail("an imported brief can only describe a candidate question")
    extra = record["additional_data_urls"]
    if not isinstance(extra, list) or len(extra) > 16:
        _fail("additional_data_urls requires a list of at most 16 links")
    for index, url in enumerate([record["source_url"], record["data_url"], *extra]):
        _public_link(url, f"link {index + 1}")
    source_date = record["source_date"]
    try:
        if re.fullmatch(r"[0-9]{4}", source_date):
            date(int(source_date), 1, 1)
        elif not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", source_date):
            raise ValueError
        else:
            _iso_date(source_date, "source_date")
    except ValueError as error:
        raise LabError("source_date must be a year or an ISO calendar date") from error
    criteria = record["criteria"]
    if not isinstance(criteria, dict) or set(criteria) != set(CRITERIA):
        _fail("brief rubric requires exactly the five feasibility criteria")
    if not all(type(value) is int and 0 <= value <= 5 for value in criteria.values()):
        _fail("rubric criteria must be integers in the range 0–5")
    if type(record["score"]) is not int or record["score"] != 4 * sum(criteria.values()):
        _fail("brief score must equal 4 × the sum of the rubric criteria")
    if type(record["revision"]) is not int or not 1 <= record["revision"] <= 10_000:
        _fail("brief revision must be a positive integer")
    _iso_date(record["catalogued_on"], "catalogued_on")
    _sha(record["sha256"], "brief sha256")
    seed = {key: record[key] for key in SEED_FIELDS}
    if canonical_digest(seed) != record["sha256"]:
        _fail("brief sha256 does not match its canonical content")
    return {**seed, "revision": record["revision"], "sha256": record["sha256"],
            "catalogued_on": record["catalogued_on"]}


def validate_public_brief_set(items: list) -> list[Candidate]:
    """Validate several briefs; duplicate IDs are refused."""
    if not isinstance(items, list) or len(items) > 1000:
        _fail("expected a list of at most 1000 public briefs")
    seen: set[str] = set()
    result = []
    for item in items:
        brief = validate_public_brief(item)
        if brief["id"] in seen:
            _fail(f"duplicate brief id: {brief['id']}")
        seen.add(brief["id"])
        result.append(brief)
    return result


def import_public_brief(data: bytes | str | Mapping, *, installed: list[Candidate] | None = None) -> dict:
    """Validate a brief and describe how it relates to the installed release. Persists nothing.

    A brief with the same ID and revision as an installed brief but different content is a revision
    conflict and is refused. The return value is a data-only review record; opening a project from it
    still requires the operator's documented source, novelty, data-rights and validation checks.
    """
    brief = validate_public_brief(data)
    release = {row["id"]: row for row in (candidates() if installed is None else installed)}
    current = release.get(brief["id"])
    if current is None:
        relation = "not_in_installed_release"
    elif brief["revision"] == current["revision"]:
        if brief["sha256"] != current["sha256"]:
            _fail(f"revision conflict: {brief['id']} revision {brief['revision']} differs from the installed brief")
        relation = "identical_to_installed"
    else:
        relation = "newer_than_installed" if brief["revision"] > current["revision"] else "older_than_installed"
    return {
        "schema_version": SCHEMA_VERSION, "kind": IMPORT_KIND, "brief": brief, "relation": relation,
        "installed_revision": current["revision"] if current else None,
        "data_only": True, "permissions_granted": [], "executable_content": "none",
        "required_review": ["source", "novelty", "data_rights", "validation"],
    }


# --- Public result manifests -------------------------------------------------------------------

def _evidence_level(value: object) -> dict:
    if not isinstance(value, dict) or set(value) != {"level", "code", "label_en", "label_ko"}:
        _fail("evidence_level requires level, code, label_en and label_ko")
    if value["code"] not in LEVEL_CODES or LEVEL_CODES[value["code"]] != value["level"]:
        _fail("evidence_level must be an L0–L3 code; demonstration levels are excluded")
    _text(value["label_en"], "evidence label", 200, multiline=False)
    _text(value["label_ko"], "evidence label", 200, multiline=False)
    return value


def _reference(value: object, name: str, default: str, statuses: tuple[str, ...]) -> object:
    if value == default:
        return value
    if not isinstance(value, dict) or set(value) != {"status", "reference_url", "checked_on", "note"}:
        _fail(f"{name} must be {default!r} or a human-verified reference object")
    if value["status"] not in statuses:
        _fail(f"{name} status must be one of {', '.join(statuses)}")
    _public_link(value["reference_url"], f"{name} reference_url")
    _iso_date(value["checked_on"], f"{name} checked_on")
    _text(value["note"], f"{name} note", 1000)
    return value


def _method(value: object) -> dict:
    if not isinstance(value, dict) or set(value) != {"id", "version", "sha256"}:
        _fail("method requires exactly id, version and sha256")
    if not isinstance(value["id"], str) or not TOKEN.fullmatch(value["id"]):
        _fail("method id must be a lowercase token")
    _text(value["version"], "method version", 64, multiline=False)
    _sha(value["sha256"], "method sha256")
    return value


def _dataset(value: object) -> dict:
    fields = {"identifier", "version", "source", "license", "sha256", "units"}
    if not isinstance(value, dict) or set(value) != fields:
        _fail(f"dataset requires exactly {', '.join(sorted(fields))}")
    for key in ("identifier", "version", "license", "units"):
        _text(value[key], f"dataset {key}", 500, multiline=False)
    _public_link(value["source"], "dataset source")
    _sha(value["sha256"], "dataset sha256")
    return value


def _metrics(value: object) -> dict:
    if not isinstance(value, dict) or not 1 <= len(value) <= 64:
        _fail("metrics requires 1–64 named values")
    for key, number in value.items():
        if not METRIC.fullmatch(key):
            _fail("metric names must be lowercase identifiers")
        if number is not None and (type(number) not in (int, float) or not math.isfinite(number)):
            _fail("metric values must be finite numbers or null")
    return value


def _claims(value: object) -> list:
    if not isinstance(value, list) or len(value) > 50:
        _fail("claims requires a list of at most 50 entries")
    for claim in value:
        if not isinstance(claim, dict) or set(claim) != {"text", "claim_type", "status", "limitations"}:
            _fail("each public claim requires exactly text, claim_type, status and limitations")
        _text(claim["text"], "claim text")
        if claim["claim_type"] is not None and claim["claim_type"] not in CLAIM_TYPES:
            _fail("unknown claim_type")
        if claim["status"] is not None and claim["status"] not in CLAIM_STATUSES:
            _fail("unknown claim status")
        if claim["limitations"] is not None:
            _text(claim["limitations"], "claim limitations")
    return value


def _reproductions(value: object) -> dict:
    fields = {"total", "independent_reproduced", "conflicting", "outcomes",
              "reserved_evaluations_recorded", "reserved_evaluations_succeeded"}
    if not isinstance(value, dict) or set(value) != fields:
        _fail("reproductions_summary fields differ from the contract")
    for key in fields - {"outcomes"}:
        _count(value[key], f"reproductions_summary {key}")
    outcomes = value["outcomes"]
    if not isinstance(outcomes, list) or len(outcomes) != value["total"] or len(outcomes) > 1000:
        _fail("reproductions_summary outcomes must list every recorded reproduction")
    for item in outcomes:
        if (not isinstance(item, dict) or set(item) != {"outcome", "independent_data"}
                or item["outcome"] not in REPRODUCTION_OUTCOMES or type(item["independent_data"]) is not bool):
            _fail("invalid reproduction outcome entry")
    if value["independent_reproduced"] != sum(i["outcome"] == "reproduced" and i["independent_data"]
                                              for i in outcomes):
        _fail("independent reproduction count disagrees with the outcomes")
    if value["conflicting"] != sum(i["outcome"] in ("failed", "contradictory") for i in outcomes):
        _fail("conflicting reproduction count disagrees with the outcomes")
    if value["reserved_evaluations_succeeded"] > value["reserved_evaluations_recorded"]:
        _fail("reserved evaluation counts are inconsistent")
    return value


def validate_public_result_manifest(data: bytes | str | Mapping) -> dict:
    """Moderation check for one public result manifest. Returns the validated plain object.

    Checks the exact field allowlist, schema and kind, refuses demonstration or synthetic evidence,
    validates links, digests, labels and counts, and requires a `status_note` for any correction or
    retraction (`status` other than `active`, or a `supersedes_manifest_id`).
    """
    record = _load(data, MAX_MANIFEST_BYTES)
    if not isinstance(record, dict):
        _fail("expected a public result manifest object")
    keys = set(record)
    if not RESULT_REQUIRED <= keys or not keys <= RESULT_REQUIRED | RESULT_OPTIONAL:
        unknown = sorted(keys - RESULT_REQUIRED - RESULT_OPTIONAL)
        missing = sorted(RESULT_REQUIRED - keys)
        _fail(f"public result manifest fields differ from the allowlist (unknown: {unknown}, missing: {missing})")
    if type(record["schema_version"]) is not int or record["schema_version"] != SCHEMA_VERSION:
        _fail("unsupported public result manifest schema_version")
    if record["kind"] != RESULT_KIND:
        _fail("expected kind public_result_manifest")
    if not isinstance(record["manifest_id"], str) or not SLUG.fullmatch(record["manifest_id"]):
        _fail("manifest_id must be a lowercase slug")
    if record["domain"] not in DOMAINS:
        _fail("result domain is outside the reviewed benign research domains")
    if "candidate_id" in record:
        if not isinstance(record["candidate_id"], str) or not SLUG.fullmatch(record["candidate_id"]):
            _fail("candidate_id must be a lowercase slug")
    _text(record["title"], "title", 300, multiline=False)
    _text(record["question"], "question", 2000)
    evidence_class = record["evidence_class"]
    if (not isinstance(evidence_class, str) or not TOKEN.fullmatch(evidence_class)
            or evidence_class in ("demo", "model_suggestion", "human_record")
            or "synthetic" in evidence_class or "demo" in evidence_class):
        _fail("demonstration, synthetic or non-empirical evidence cannot be listed as a public scientific result")
    level = _evidence_level(record["evidence_level"])
    if level["level"] not in ("L2", "L3"):
        _fail("a public result manifest requires an accepted empirical analysis (L2 or L3)")
    _reference(record["external_review"], "external_review", "not_obtained", ("human_verified_reference",))
    _reference(record["publication"], "publication", "not_published", PUBLICATION_STATUSES)
    if record["outcome"] not in OUTCOMES:
        _fail(f"outcome must be one of {', '.join(OUTCOMES)}")
    if record["outcome_scope"] not in OUTCOME_SCOPES:
        _fail(f"outcome_scope must be one of {', '.join(OUTCOME_SCOPES)}")
    _method(record["method"])
    _dataset(record["dataset"])
    _metrics(record["metrics"])
    _claims(record["claims"])
    repro = _reproductions(record["reproductions_summary"])
    if (level["level"] == "L3") != (repro["independent_reproduced"] > 0):
        _fail("L3 evidence_level requires at least one independent reproduction, and L2 cannot claim one")
    limitations = record["limitations"]
    if not isinstance(limitations, list) or not 1 <= len(limitations) <= 32:
        _fail("limitations requires 1–32 entries")
    for item in limitations:
        _text(item, "limitation")
    _text(record["ai_disclosure"], "ai_disclosure", 2000)
    _sha(record["bundle_sha256"], "bundle_sha256")
    _text(record["rights_statement"], "rights_statement", 2000)
    if record["status"] not in RESULT_STATUSES:
        _fail(f"status must be one of {', '.join(RESULT_STATUSES)}")
    supersedes = record.get("supersedes_manifest_id")
    if supersedes is not None and (not isinstance(supersedes, str) or not SLUG.fullmatch(supersedes)
                                   or supersedes == record["manifest_id"]):
        _fail("supersedes_manifest_id must name a different manifest")
    if "supersedes_manifest_id" in record and supersedes is None:
        _fail("omit supersedes_manifest_id rather than setting it to null")
    if "status_note" in record:
        _text(record["status_note"], "status_note", 2000)
    elif record["status"] != "active" or supersedes is not None:
        _fail("a correction or retraction requires a status_note explaining it")
    return record


def _resolve_domain(candidate_id: str | None, domain: str | None) -> tuple[str, str | None]:
    if candidate_id is None:
        if domain not in DOMAINS:
            _fail("supply a catalogue candidate_id or a reviewed research domain")
        return domain, None
    row = next((row for row in candidates() if row["id"] == candidate_id), None)
    if row is None:
        _fail("candidate_id is not in the installed public catalogue")
    if domain is not None and domain != row["domain"]:
        _fail("domain differs from the catalogue candidate's domain")
    return row["domain"], candidate_id


def build_public_result_manifest(
    bundle: Mapping, *, manifest_id: str, title: str, rights_statement: str,
    candidate_id: str | None = None, domain: str | None = None, question: str | None = None,
    external_review: object = "not_obtained", publication: object = "not_published",
    status: str = "active", supersedes_manifest_id: str | None = None, status_note: str | None = None,
) -> dict:
    """Build a sanitized public result manifest from an approved empirical local export bundle.

    The bundle is verified first (record digests, G1–G7 chain, approval digest, derived labels). Only
    named public-safe fields are copied into a new object; actors, rationales, record and project IDs,
    reproducer names and notes, drafts, coverage tables and local paths are never included. Title,
    candidate or domain, and the rights statement are human-supplied because the bundle does not carry
    them. Synthetic walkthroughs and demo evidence are refused.
    """
    if not isinstance(bundle, Mapping) or not isinstance(bundle.get("contents"), Mapping):
        _fail("expected a local export bundle with contents and approval")
    kind = bundle["contents"].get("kind")
    if kind != EMPIRICAL_BUNDLE:
        _fail("only an empirical_local_bundle can become a public result; synthetic walkthroughs and demo "
              "bundles are software demonstrations")
    from packages.research_core.reproduction import verify_bundle

    bundle = copy.deepcopy(dict(bundle))
    report = verify_bundle(bundle)
    if report.get("verified") is not True or report.get("scope") != EMPIRICAL_BUNDLE:
        _fail("the empirical bundle failed verification")
    contents = bundle["contents"]
    if contents["evidence_class"] == "demo" or contents["evidence_level"].get("synthetic"):
        _fail("demonstration evidence cannot be listed as a public scientific result")
    stages = contents["stages"]
    run = stages["analysis"]["artifact"]["payload"]["result"]
    data = stages["data"]["artifact"]["payload"]["content"]
    hypothesis = stages["hypothesis"]["artifact"]["payload"]
    manuscript = stages["manuscript"]["artifact"]["payload"]["content"]
    resolved_domain, resolved_candidate = _resolve_domain(candidate_id, domain)
    level = contents["evidence_level"]
    analysis = stages["analysis"]["artifact"]
    reproductions = [record["payload"] for record in evidence.current_reproductions(contents["reproductions"], analysis)]
    reserved = [record["payload"]
                for record in evidence.lineage_reserved_evaluations(contents["reserved_evaluations"], analysis)]
    metrics = {key: value for key, value in (run.get("metrics") or {}).items()
               if value is None or (type(value) in (int, float))}
    manifest: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION, "kind": RESULT_KIND, "manifest_id": manifest_id,
        "domain": resolved_domain, "title": title,
        "question": question if question is not None else hypothesis.get("question"),
        "evidence_class": contents["evidence_class"],
        "evidence_level": {key: level[key] for key in ("level", "code", "label_en", "label_ko")},
        "external_review": external_review, "publication": publication,
        "outcome": contents["outcome"], "outcome_scope": contents["outcome_scope"],
        "method": {key: run["method"][key] for key in ("id", "version", "sha256")},
        "dataset": {"identifier": data["identifier"], "version": data["version"], "source": data["source"],
                    "license": data["license"], "sha256": data["sha256"], "units": data["units"]},
        "metrics": metrics,
        "claims": [{"text": claim["text"], "claim_type": claim["claim_type"], "status": claim["status"],
                    "limitations": claim["limitations"]} for claim in contents["claims"]],
        "reproductions_summary": {
            "total": len(reproductions),
            "independent_reproduced": sum(r["outcome"] == "reproduced" and r["independent_data"] is True
                                          for r in reproductions),
            "conflicting": sum(r["outcome"] in ("failed", "contradictory") for r in reproductions),
            "outcomes": [{"outcome": r["outcome"], "independent_data": r["independent_data"]}
                         for r in reproductions],
            "reserved_evaluations_recorded": len(reserved),
            "reserved_evaluations_succeeded": sum(r.get("status") == "succeeded" for r in reserved),
        },
        "limitations": list(contents["limitations"]),
        "ai_disclosure": manuscript["ai_disclosure"],
        "bundle_sha256": bundle["approval"]["payload"]["bundle_sha256"],
        "rights_statement": rights_statement, "status": status,
    }
    if resolved_candidate is not None:
        manifest["candidate_id"] = resolved_candidate
    if supersedes_manifest_id is not None:
        manifest["supersedes_manifest_id"] = supersedes_manifest_id
    if status_note is not None:
        manifest["status_note"] = status_note
    return validate_public_result_manifest(manifest)


def revise_public_result_status(manifest: Mapping, *, status: str, status_note: str) -> dict:
    """Mark a listed manifest corrected or retracted. The entry stays public with its explanation."""
    if status not in ("corrected", "retracted"):
        _fail("a status revision must be corrected or retracted")
    record = validate_public_result_manifest(manifest)
    return validate_public_result_manifest({**record, "status": status, "status_note": status_note})


def canonical_manifest_json(manifest: Mapping) -> str:
    """The downloadable form: key-sorted, indented UTF-8 JSON with a trailing newline."""
    return json.dumps(manifest, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False) + "\n"


def load_public_results(directory: Path) -> list[dict]:
    """Load and validate every `<manifest_id>.json` in a reviewed results directory.

    Only regular files are read; symbolic links, subdirectories and oversized files are refused.
    Duplicate IDs and dangling or inconsistent correction links are refused, so a corrected or
    retracted entry cannot silently disappear from the index.
    """
    directory = Path(directory)
    names = sorted(name for name in os.listdir(directory) if name.endswith(".json"))
    if len(names) > MAX_RESULT_FILES:
        _fail(f"more than {MAX_RESULT_FILES} result manifests")
    manifests: dict[str, dict] = {}
    for name in names:
        path = directory / name
        try:
            fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
        except OSError as error:
            raise LabError(f"cannot open result manifest {name}") from error
        with os.fdopen(fd, "rb") as stream:
            if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
                _fail(f"result manifest {name} is not a regular file")
            raw = stream.read(MAX_MANIFEST_BYTES + 1)
        manifest = validate_public_result_manifest(raw)
        if name != f"{manifest['manifest_id']}.json":
            _fail(f"result manifest file {name} must be named after its manifest_id")
        manifests[manifest["manifest_id"]] = manifest
    superseded: dict[str, str] = {}
    for manifest in manifests.values():
        target = manifest.get("supersedes_manifest_id")
        if target is None:
            continue
        if target not in manifests:
            _fail(f"{manifest['manifest_id']} supersedes {target}, which is missing from the results")
        if target in superseded:
            _fail(f"{target} is superseded by more than one manifest")
        if manifests[target]["status"] == "active":
            _fail(f"{target} is superseded but still marked active; mark it corrected or retracted")
        superseded[target] = manifest["manifest_id"]
    for start in manifests:
        seen = {start}
        current = manifests[start].get("supersedes_manifest_id")
        while current is not None:
            if current in seen:
                _fail(f"circular supersedes_manifest_id cycle involving {current}")
            seen.add(current)
            current = manifests[current].get("supersedes_manifest_id")
    known = {row["id"]: row for row in candidates()}
    for manifest in manifests.values():
        candidate = manifest.get("candidate_id")
        if candidate is not None and (candidate not in known or known[candidate]["domain"] != manifest["domain"]):
            _fail(f"{manifest['manifest_id']} links an unknown candidate or a different domain")
    return [manifests[key] for key in sorted(manifests)]
