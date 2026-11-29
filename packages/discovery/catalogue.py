"""Read bundled metadata and record an operator's decision to open a study."""
from __future__ import annotations

import hashlib
import json
import re
from datetime import date
from importlib.resources import files
from typing import TYPE_CHECKING, TypedDict
from urllib.parse import urlsplit

from packages.research_core.store import DOMAINS, Conflict, LabError

if TYPE_CHECKING:
    from packages.research_core.store import Store

REVIEW_CHECKS = ("source", "novelty", "data_rights", "validation")
CRITERIA = ("data_access", "validation", "research_gap", "scope", "resource_fit")


class SeedText(TypedDict):
    id: str
    title: str
    domain: str
    status: str
    question: str
    summary: str
    known_gap: str
    source_title: str
    source_url: str
    source_id: str
    source_date: str
    source_status: str
    data_url: str
    validation: str
    resource_estimate: str
    uncertainty: str
    score_label: str


class Candidate(SeedText):
    """Versioned public brief returned by discovery and used by the static site."""
    score: int
    criteria: dict[str, int]
    additional_data_urls: list[str]
    revision: int
    sha256: str
    catalogued_on: str


CATALOGUED_ON = "2026-11-28"
# Explicit public release set. A changed brief requires a new revision and digest.
RELEASES = {
    "korean-streamflow": (1, "edd3c7c4252b28a896b0ec878dddd517999182791aa3e1f4bba311557c020b35"),
    "variable-stars": (1, "d0945e3c9ae250f7cedeb2887598bdfd35cfe1f1f9f090d53ef2c1f8da242362"),
    "building-energy": (1, "d50d3458b08189a58f006d9d99a1766529fbbad763e521dcf5e16fc718623ade"),
    "urban-heat": (1, "7a9f6ea76fd8e8820d701dc7a0e7393b1ea892bdb86218d02e6703c7fdda953e"),
    "solar-pv": (1, "698a07c9de831d27543d5363cc8d6994150cdd7ad4d3e276d495fd3062b31ebe"),
}


def _unique_fields(pairs: list) -> dict:
    result = dict(pairs)
    if len(result) != len(pairs):
        raise LabError("Duplicate field in catalogue JSON")
    return result


def _text(value: object, maximum: int = 4096) -> bool:
    return isinstance(value, str) and bool(value.strip()) and len(value) <= maximum


def _public_link(value: object) -> bool:
    if not _text(value) or any(c.isspace() or ord(c) < 32 for c in value) or "\\" in value:
        return False
    try:
        parts = urlsplit(value)
        return parts.scheme == "https" and bool(parts.hostname) and parts.username is None
    except ValueError:
        return False


def _validate_seed(record: dict) -> None:
    fields = SeedText.__required_keys__ | {"additional_data_urls", "score", "criteria"}
    if not isinstance(record, dict) or set(record) != fields:
        raise LabError("Missing or unknown public candidate fields")
    if not all(_text(record[key]) for key in SeedText.__required_keys__):
        raise LabError("Candidate metadata requires nonempty bounded text")
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,63}", record["id"]):
        raise LabError("Invalid candidate ID")
    if record["status"] != "candidate" or record["domain"] not in DOMAINS:
        raise LabError("Candidate is outside the local domain or status registry")
    extra = record["additional_data_urls"]
    if not isinstance(extra, list) or len(extra) > 16:
        raise LabError("Invalid additional data links")
    if not all(_public_link(url) for url in [record["source_url"], record["data_url"], *extra]):
        raise LabError("Expected public HTTPS references without credentials")
    source_date = record["source_date"]
    try:
        if re.fullmatch(r"[0-9]{4}", source_date):
            date(int(source_date), 1, 1)
        elif re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", source_date):
            date.fromisoformat(source_date)
        else:
            raise ValueError
    except ValueError as error:
        raise LabError("Source date must be a year or an ISO calendar date") from error
    criteria = record["criteria"]
    if not isinstance(criteria, dict) or set(criteria) != set(CRITERIA):
        raise LabError("Missing or unknown feasibility criteria")
    if not all(type(value) is int and 0 <= value <= 5 for value in criteria.values()):
        raise LabError("Criterion scores must be integers in the range 0–5")
    if type(record["score"]) is not int or record["score"] != 4 * sum(criteria.values()):
        raise LabError("Aggregate disagrees with the feasibility rubric")


def _catalogue(data: bytes) -> list[Candidate]:
    try:
        rows = json.loads(data, object_pairs_hook=_unique_fields)
    except (UnicodeError, json.JSONDecodeError) as error:
        raise LabError("Invalid public catalogue JSON") from error
    if not isinstance(rows, list):
        raise LabError("Expected a public candidate list")
    seen = set()
    result = []
    for row in rows:
        _validate_seed(row)
        identifier = row["id"]
        if identifier in seen:
            raise LabError(f"Duplicate candidate ID: {identifier}")
        seen.add(identifier)
        canonical = json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
        digest = hashlib.sha256(canonical).hexdigest()
        release = RELEASES.get(identifier)
        if release is None or release[1] != digest:
            raise LabError(f"Candidate content has no matching public revision: {identifier}")
        result.append({**row, "sha256": digest, "revision": release[0], "catalogued_on": CATALOGUED_ON})
    if seen != RELEASES.keys():
        raise LabError("Missing released candidate")
    return sorted(result, key=lambda entry: (-entry["score"], entry["id"]))


def candidates(query: str = "", domain: str | None = None) -> list[Candidate]:
    """Filter the installed public snapshot; never consult a lab or online service."""
    if domain is not None and domain not in DOMAINS:
        raise LabError("Unknown research domain")
    if not isinstance(query, str) or len(query) > 512:
        raise LabError("Search text must be at most 512 characters")
    with files("examples").joinpath("opportunities.json").open("rb") as file:
        data = file.read(256 * 1024 + 1)
    if len(data) > 256 * 1024:
        raise LabError("Catalogue exceeds the local size limit")
    needle = query.strip().casefold()
    searchable = ("title", "domain", "question", "source_id", "source_title", "known_gap")
    return [
        row for row in _catalogue(data)
        if (domain is None or row["domain"] == domain)
        and any(needle in row[field].casefold() for field in searchable)
    ]


def _reviewed_candidate(store: Store, candidate_id: str, expected_sha256: str, actor: str,
                        rationale: str, request_id: str) -> Candidate:
    candidate = store.candidate_for_retry(request_id)
    if candidate is not None and candidate["id"] != candidate_id:
        raise Conflict("Request ID was already used for a different candidate")
    if candidate is None:
        candidate = next((row for row in candidates() if row["id"] == candidate_id), None)
    if candidate is None:
        raise LabError("Unknown candidate ID")
    if expected_sha256 != candidate["sha256"]:
        raise Conflict("Candidate snapshot changed; review the current revision")
    if not _text(actor, 120) or not _text(rationale, 2000):
        raise LabError("A named operator and a reason for the review decision are required")
    return candidate


def triage_history(store: Store, candidate_id: str) -> list[dict]:
    """Read private decisions, including those for an earlier or removed brief."""
    return store.triage_history(candidate_id)


def triage(
    store: Store, candidate_id: str, actor: str, rationale: str, request_id: str, *,
    decision: str, expected_sha256: str, expected_triage_revision: int,
) -> dict:
    """Defer or decline a candidacy without creating a research project."""
    if decision not in ("deferred", "declined"):
        raise LabError("Expected a deferred or declined decision")
    candidate = _reviewed_candidate(store, candidate_id, expected_sha256, actor, rationale, request_id)
    return store.decide_candidate(
        candidate=candidate, actor=actor.strip(), rationale=rationale.strip(), request_id=request_id,
        decision=decision, expected_triage_revision=expected_triage_revision,
    )


def accept(
    store: Store, candidate_id: str, actor: str, rationale: str, request_id: str, *,
    expected_sha256: str, checks: dict[str, str], expected_triage_revision: int = 0,
) -> dict:
    """Accept an exact reviewed brief, opening a project in the same transaction."""
    candidate = _reviewed_candidate(store, candidate_id, expected_sha256, actor, rationale, request_id)
    if not isinstance(checks, dict) or set(checks) != set(REVIEW_CHECKS):
        raise LabError("Document source, novelty, data_rights and validation checks")
    if not all(_text(note, 2000) for note in checks.values()):
        raise LabError("Every review check needs a written note")
    return store.decide_candidate(
        candidate=candidate, actor=actor.strip(), rationale=rationale.strip(), request_id=request_id,
        decision="accepted", expected_triage_revision=expected_triage_revision,
        checks={key: checks[key].strip() for key in REVIEW_CHECKS},
    )
