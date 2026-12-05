"""Evidence level, claim normalization and verification records derived only from the journal.

The workbench and the empirical export bundle both use these functions, so a displayed label and an
exported label cannot drift. Every result is a pure function of immutable records.
"""
from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from .protocol import record_ref

CAMELS_METHOD_ID = "oal.camels_kr.monthly_median"
VARIABLE_STARS_METHOD_ID = "oal.variable_stars.phase_template"
EMPIRICAL_PILOT_METHODS = (CAMELS_METHOD_ID, VARIABLE_STARS_METHOD_ID)


def _is_demo(active: Mapping[str, dict]) -> bool:
    hypothesis = active.get("hypothesis")
    illustrative = bool(hypothesis and hypothesis["payload"].get("content", {}).get("study_type") == "illustrative")
    return illustrative or any(item["payload"].get("evidence_class") == "demo" for item in active.values())


def current_reproductions(records: Iterable[dict], analysis: dict | None) -> list[dict]:
    """Reproduction reports that reference the exact accepted analysis run."""
    if analysis is None:
        return []
    ref = record_ref(analysis)
    return [r for r in records if r["kind"] == "reproduction_report" and r["payload"].get("analysis") == ref]


def lineage_reserved_evaluations(records: Iterable[dict], analysis: dict | None) -> list[dict]:
    """Reserved evaluations of the exact accepted development run, including failed attempts."""
    if analysis is None:
        return []
    ref = record_ref(analysis)
    return [r for r in records if r["kind"] == "reserved_evaluation" and r["payload"].get("development_run") == ref]


def evidence_level(active: Mapping[str, dict], accepted: Mapping[str, dict],
                   records: Sequence[dict] = ()) -> dict[str, Any]:
    """Derive a truthful evidence level strictly from reviewed records.

    Synthetic studies always remain DEMO. L3 requires an accepted empirical analysis and a recorded
    reproduction of that exact run with outcome ``reproduced`` on independent data. A reserved-basin
    evaluation is disclosed but does not by itself raise the level.
    """
    if _is_demo(active):
        return {
            "code": "synthetic_demo",
            "level": "DEMO",
            "synthetic": True,
            "label_en": "Illustrative · synthetic workflow",
            "label_ko": "합성 데이터 절차 예시",
        }
    analysis = accepted.get("analysis")
    empirical = bool(analysis and analysis["kind"] == "run" and analysis["payload"].get("status") == "succeeded"
                     and analysis["payload"].get("evidence_class") not in (None, "demo"))
    if empirical:
        reproductions = current_reproductions(records, analysis)
        reproduced = [r for r in reproductions if r["payload"]["outcome"] == "reproduced"
                      and r["payload"]["independent_data"] is True]
        conflicting = sum(r["payload"]["outcome"] in ("failed", "contradictory") for r in reproductions)
        evaluated = any(r["payload"].get("status") == "succeeded"
                        for r in lineage_reserved_evaluations(records, analysis))
        summary = {
            "reproductions": len(reproductions),
            "independent_reproductions": len(reproduced),
            "conflicting_reproductions": conflicting,
            "reserved_evaluation_recorded": evaluated,
        }
        if reproduced:
            suffix_en = " · Conflicting reproduction also recorded" if conflicting else ""
            suffix_ko = " · 상충하는 재현 결과도 기록됨" if conflicting else ""
            return {
                "code": "L3_reproduced",
                "level": "L3",
                "synthetic": False,
                "label_en": "Independently reproduced (L3)" + suffix_en,
                "label_ko": "독립 재현 확인 (L3)" + suffix_ko,
                **summary,
            }
        if analysis["payload"].get("evidence_class") == "development_estimate":
            method_id = ((analysis["payload"].get("result") or {}).get("method") or {}).get("id")
            if evaluated:
                pending_en = ("Reserved-basin evaluation recorded" if method_id == CAMELS_METHOD_ID
                              else "Reserved-sample evaluation recorded")
                pending_ko = ("예비 유역 평가 기록됨" if method_id == CAMELS_METHOD_ID
                              else "예비 표본 평가 기록됨")
            else:
                pending_en = "Independent evaluation pending"
                pending_ko = "독립 평가 대기"
            return {
                "code": "L2_development",
                "level": "L2",
                "synthetic": False,
                "label_en": f"Initial development result (L2) · {pending_en}",
                "label_ko": f"개발 표본 초기 결과 (L2) · {pending_ko}",
                **summary,
            }
        return {
            "code": "L2_empirical",
            "level": "L2",
            "synthetic": False,
            "label_en": "Initial empirical result (L2)",
            "label_ko": "초기 실증 결과 (L2)",
            **summary,
        }
    if {"literature", "hypothesis"}.issubset(accepted):
        return {
            "code": "L1_reviewed",
            "level": "L1",
            "synthetic": False,
            "label_en": "Background reviewed (L1)",
            "label_ko": "연구 배경 검토 완료 (L1)",
        }
    return {
        "code": "L0_proposed",
        "level": "L0",
        "synthetic": False,
        "label_en": "Proposed (L0)",
        "label_ko": "연구 제안 (L0)",
    }


def normalize_claims(manuscript: dict | None) -> list[dict[str, Any]]:
    """Return the manuscript's claims; a legacy single claim becomes one entry without invented labels.

    A synthesized legacy entry has ``source: "legacy_claim"`` and ``claim_type``/``status`` of ``None``
    because the author never chose them.
    """
    if manuscript is None:
        return []
    body = manuscript["payload"]
    content = body.get("content") or {}
    if "claims" in content:
        return [{**claim, "source": "claims", "manuscript_record_id": manuscript["id"]}
                for claim in content["claims"]]
    basis = body.get("claim_basis")
    return [{
        "id": "claim-1",
        "text": content.get("claim"),
        "claim_type": None,
        "evidence_ids": [basis["id"]] if isinstance(basis, dict) and isinstance(basis.get("id"), str) else [],
        "counter_evidence_ids": [],
        "status": None,
        "limitations": content.get("limitations"),
        "source": "legacy_claim",
        "manuscript_record_id": manuscript["id"],
    }]


def claim_record_ids(claims: Iterable[dict]) -> list[str]:
    """Every record ID a normalized claim list cites, in first-seen order."""
    seen: dict[str, None] = {}
    for claim in claims:
        for key in ("evidence_ids", "counter_evidence_ids"):
            for record_id in claim.get(key) or ():
                seen.setdefault(record_id, None)
    return list(seen)


# --- Canonical evidence and proposal classifier --------------------------------------------------------
#
# Pure, additive predicates shared by tests and future callers. Every predicate accepts untrusted journal
# shapes: a malformed nested field makes it return ``False`` (or an error entry), never raise.

FIXTURE_DATASET_ID = "oal.demo.v1"
FIXTURE_SHA256 = "efc7402c4a4aa2f6eaa72220b913f37c308816dd489b04db9594895b5ba15d7b"
FIXTURE_METHOD_ID = "oal.fixture.mae"

#: The only (record kind, evidence class) pairs that can be a measured observation. A swapped pair, ``demo``,
#: ``model_suggestion``, ``human_review``, ``reproduction_report`` (operator-entered) or an unknown class is
#: never measured evidence.
MEASURED_KIND_CLASS_PAIRS: frozenset[tuple[str, str]] = frozenset({
    ("run", "development_estimate"),
    ("run", "independent_evaluation"),
    ("reserved_evaluation", "independent_evaluation"),
})
CLAIM_SIDES = ("supporting", "counter")
_SIDE_KEYS = (("supporting", "evidence_ids"), ("counter", "counter_evidence_ids"))
_SYNTHETIC_TYPES = ("simulated", "synthetic")
_LINEAGE_KEYS = ("depends_on", "inputs")


def _dict(value: Any) -> Mapping[str, Any]:
    return value if isinstance(value, Mapping) else {}


def _payload(record: Any) -> Mapping[str, Any] | None:
    if not isinstance(record, Mapping):
        return None
    payload = record.get("payload")
    return payload if isinstance(payload, Mapping) else None


def _text(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _ref(value: Any) -> tuple[str, str] | None:
    if isinstance(value, Mapping) and isinstance(value.get("id"), str) and isinstance(value.get("sha256"), str):
        return value["id"], value["sha256"]
    return None


def _records(values: Any) -> list[Mapping[str, Any]]:
    if isinstance(values, Mapping):
        values = list(values.values())
    if not isinstance(values, (list, tuple)):
        return []
    return [value for value in values if isinstance(value, Mapping)]


def _finite_number(value: Any) -> bool:
    """A finite real number (``bool`` excluded). An int too large for a float is not finite, as in JSON/JS."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _numeric_metrics(value: Any) -> bool:
    """A dict with at least one finite real metric whose other values are finite reals or ``None``.

    ``None`` is a legitimate "not computable" metric (for example ``median_phase_correlation`` when no object
    has a phase correlation). Non-finite numbers, booleans, strings and nested values are never accepted.
    """
    if not isinstance(value, Mapping):
        return False
    metrics = list(value.values())
    return (all(metric is None or _finite_number(metric) for metric in metrics)
            and any(_finite_number(metric) for metric in metrics))


def _dataset_marker(block: Mapping[str, Any]) -> bool:
    return (block.get("sha256") == FIXTURE_SHA256 or block.get("dataset_sha256") == FIXTURE_SHA256
            or block.get("identifier") == FIXTURE_DATASET_ID or block.get("dataset_id") == FIXTURE_DATASET_ID
            or block.get("observation_type") in _SYNTHETIC_TYPES or block.get("kind") == "demo"
            or block.get("simulated") is True or block.get("synthetic") is True)


def _has_synthetic_marker(record: Any) -> bool:
    """Whether one record carries a fixture or simulated-data marker, whatever its relabeled class says."""
    payload = _payload(record)
    if payload is None:
        return False
    content = _dict(payload.get("content"))
    result = _dict(payload.get("result"))
    if "demo" in (payload.get("evidence_class"), result.get("evidence_class")):
        return True
    if content.get("study_type") in ("illustrative", *_SYNTHETIC_TYPES):
        return True
    if FIXTURE_METHOD_ID in (_dict(result.get("method")).get("id"), payload.get("method_id"),
                             content.get("method_id")):
        return True
    blocks = (payload, content, result, _dict(result.get("manifest")), _dict(result.get("dataset")))
    return any(_dataset_marker(block) for block in blocks)


def _synthetic(active: Any, roots: Sequence[Mapping[str, Any]], records: Any) -> bool:
    try:
        if isinstance(active, Mapping) and _is_demo(active):
            return True
    except (TypeError, KeyError, AttributeError):
        pass  # a malformed slot must not hide a marker in another slot; fall through to the tolerant scan
    return any(_has_synthetic_marker(record) for record in _lineage_closure(roots, records))


def is_synthetic_lineage(active: Mapping[str, dict], records: Sequence[dict] = ()) -> bool:
    """True when the current study is a synthetic walkthrough, independently of any relabeled evidence class.

    Checks ``_is_demo`` and scans every active record plus the records its lineage references
    (``depends_on``/``inputs``/``development_run``, resolved by exact ``(id, sha256)`` in ``records``) for the
    bundled fixture digest, the ``oal.demo.v1`` identifier, the fixture method or simulated-data flags.
    ``records`` may be the full journal: unreferenced history, such as a demo attempt superseded by a
    reopened stage, is not part of the current study and is not scanned.
    """
    return _synthetic(active, _records(active), records)


def _recorded_inputs(payload: Mapping[str, Any]) -> list[Any] | None:
    """The run's input refs from exactly one source, never merged.

    ``depends_on`` is authoritative whenever it is present and not ``None`` (even empty or malformed); only
    without it is ``inputs`` used, and only without both are the explicit ``hypothesis``/``data`` refs used.
    A malformed source returns ``None`` so a stale ref there can never be papered over by a fallback key.
    """
    for key in _LINEAGE_KEYS:
        if payload.get(key) is not None:
            items = payload[key]
            return list(items) if isinstance(items, (list, tuple)) else None
    return [payload[stage] for stage in ("hypothesis", "data") if stage in payload]


def _pinned_run_inputs(payload: Mapping[str, Any], accepted: Mapping[str, Any]) -> bool:
    """The run's recorded input refs are exactly the currently accepted hypothesis and data refs."""
    expected = {stage: _ref(accepted.get(stage)) for stage in ("hypothesis", "data")}
    if None in expected.values():
        return False
    for stage in ("hypothesis", "data"):  # an explicit ref must never contradict the accepted input
        if stage in payload and _ref(payload[stage]) != expected[stage]:
            return False
    items = _recorded_inputs(payload)
    if not items:
        return False
    recorded = [_ref(item) for item in items]
    # Every recorded ref must be valid and accepted: an extra discarded ref means the run read stale inputs.
    return None not in recorded and set(recorded) == set(expected.values())


def _measured(record: Mapping[str, Any], accepted: Mapping[str, Any]) -> bool:
    payload = _payload(record)
    if payload is None:
        return False
    kind, evidence_class = record.get("kind"), payload.get("evidence_class")
    if not (isinstance(kind, str) and isinstance(evidence_class, str)):
        return False
    if (kind, evidence_class) not in MEASURED_KIND_CLASS_PAIRS or payload.get("status") != "succeeded":
        return False
    if not _numeric_metrics(_dict(payload.get("result")).get("metrics")):
        return False
    if not (_text(payload.get("actor")) or _text(payload.get("executed_by"))):
        return False
    if kind == "run":
        return _pinned_run_inputs(payload, accepted)
    development = accepted.get("analysis")
    reference = _ref(payload.get("development_run"))
    if reference is None or reference != _ref(development) or not isinstance(development, Mapping):
        return False
    development_payload = _payload(development)
    return (development.get("kind") == "run" and development_payload is not None
            and development_payload.get("evidence_class") == "development_estimate"
            and _measured(development, accepted))


def _referenced(payload: Mapping[str, Any]) -> list[tuple[str, str]]:
    """Refs a record's lineage points at: its inputs and, for an evaluation, its development run.

    When ``depends_on`` is present (not ``None``), it is authoritative for input refs and is not
    merged with fallback ``inputs``/``hypothesis``/``data`` keys.
    """
    refs: list[Any] = []
    depends = payload.get("depends_on")
    if depends is not None:
        if isinstance(depends, (list, tuple)):
            refs.extend(depends)
    else:
        items = payload.get("inputs")
        if isinstance(items, (list, tuple)):
            refs.extend(items)
        refs.extend(payload.get(key) for key in ("hypothesis", "data"))
    refs.extend(payload.get(key) for key in ("development_run", "analysis"))
    return [ref for ref in map(_ref, refs) if ref is not None]


def _lineage_closure(roots: Sequence[Mapping[str, Any]], records: Any) -> list[Mapping[str, Any]]:
    """``roots`` plus every record they transitively reference, resolved by exact ``(id, sha256)``.

    ``supersedes`` is not followed: a superseded attempt is history, not an input of its successor.
    Visited-set deduplication prevents cycles without silently truncating deep linear chains.
    """
    by_ref: dict[tuple[str, str], Mapping[str, Any]] = {}
    for item in _records(records):
        ref = _ref(item)
        if ref is not None:
            by_ref.setdefault(ref, item)
    lineage: list[Mapping[str, Any]] = list(roots)
    seen = {id(item) for item in roots}
    frontier = list(roots)
    while frontier:
        following: list[Mapping[str, Any]] = []
        for item in frontier:
            payload = _payload(item)
            for ref in _referenced(payload) if payload is not None else ():
                target = by_ref.get(ref)
                if target is not None and id(target) not in seen:
                    seen.add(id(target))
                    lineage.append(target)
                    following.append(target)
        frontier = following
    return lineage


def lineage_records(record: Any, active: Any, accepted: Any, records: Any = ()) -> list[Mapping[str, Any]]:
    """The records a judgment of ``record`` rests on, never unrelated history from the journal.

    Returns the active and accepted records, ``record`` itself, and the transitive closure of records their
    lineage references (``depends_on``/``inputs``/``development_run``) resolved by exact ``(id, sha256)``
    in ``records``. A superseded demo attempt that nothing current references does not taint a current run.
    """
    return _lineage_closure([*_records(active), *_records(accepted), *_records([record])], records)


def is_measured_evidence_record(record: Mapping[str, Any], active: Mapping[str, dict],
                                accepted: Mapping[str, dict], records: Sequence[dict] = ()) -> bool:
    """Whether ``record`` is a succeeded, attributed, lineage-pinned measurement on non-synthetic data.

    Only ``MEASURED_KIND_CLASS_PAIRS`` qualify. A run must pin the accepted hypothesis and data refs (a repeat
    on identical pinned inputs qualifies; a run on discarded or reopened inputs does not). A reserved
    evaluation must reference the accepted, itself qualifying, development run. ``records`` may be the full
    journal: only the candidate's lineage (``lineage_records``) is scanned for synthetic markers, so a demo
    attempt superseded by a reopened stage does not taint a later empirical run.
    """
    try:
        if not isinstance(record, Mapping) or not isinstance(accepted, Mapping):
            return False
        roots = [*_records(active), *_records(accepted), record]
        if _synthetic(active, roots, records):
            return False
        return _measured(record, accepted)
    except (TypeError, KeyError, AttributeError, ValueError, OverflowError, RecursionError):
        return False


def is_usable_model_proposal(record: Mapping[str, Any]) -> bool:
    """A succeeded ``provider_run`` receipt carrying non-blank suggestion text.

    The provider contract (``packages.providers._valid_output``) stores the text at ``output.suggestion``;
    an explicit top-level ``suggestion`` string is also accepted. Other output keys (``error``, metadata) are
    never suggestion text. Pending reservations, ``failed``, ``stale``/``stale_discarded`` receipts (even
    with retained text) and blank suggestions are never an active proposal. A proposal is not evidence.
    """
    payload = _payload(record)
    if payload is None or record.get("kind") != "provider_run" or payload.get("status") != "succeeded":
        return False
    return _text(_dict(payload.get("output")).get("suggestion")) or _text(payload.get("suggestion"))


def reproduction_matches_claim_side(record: Mapping[str, Any], side: str) -> bool:
    """Whether an operator-entered reproduction report can be cited on ``side`` of a claim.

    ``reproduced`` supports; ``failed`` or ``contradictory`` counters; ``inconclusive`` fits neither. The
    report must carry non-empty numeric metrics. It is never measured evidence in its own right.
    """
    payload = _payload(record)
    if payload is None or record.get("kind") != "reproduction_report" or not isinstance(side, str):
        return False
    if side not in CLAIM_SIDES or not _numeric_metrics(payload.get("metrics")):
        return False
    outcome = payload.get("outcome")
    if side == "supporting":
        return outcome == "reproduced"
    return outcome in ("failed", "contradictory")


def validate_claim_digest_pins(claims: Sequence[Mapping[str, Any]], pins: Mapping[tuple[str, str, str], str],
                               records_by_id: Mapping[str, Mapping[str, Any]]) -> list[dict[str, str]]:
    """Check that every cited ``(claim_id, side, record_id)`` has its own pin equal to the record's digest.

    A pin recorded for another claim or for the opposite side never satisfies a citation. A blank digest on
    the pin or the record never matches, even when both are blank. Malformed ``claims`` or citation lists are
    reported, never skipped. Each problem is reported once as ``{"claim_id", "side", "record_id", "reason"}``.
    """
    if not isinstance(claims, (list, tuple)):
        return [{"claim_id": "", "side": "", "record_id": "", "reason": "malformed_claims"}]
    pins = pins if isinstance(pins, Mapping) else {}
    records_by_id = records_by_id if isinstance(records_by_id, Mapping) else {}
    pinned_ids = {key[2] for key in pins if isinstance(key, tuple) and len(key) == 3}
    errors: list[dict[str, str]] = []
    seen: set[tuple[str, str, str]] = set()

    def fail(claim_id: str, side: str, record_id: str, reason: str) -> None:
        if (claim_id, side, record_id) not in seen:
            seen.add((claim_id, side, record_id))
            errors.append({"claim_id": claim_id, "side": side, "record_id": record_id, "reason": reason})

    for claim in claims:
        if not isinstance(claim, Mapping) or not _text(claim.get("id")):
            fail("", "", "", "malformed_claim")
            continue
        claim_id = claim["id"]
        for side, key in _SIDE_KEYS:
            if key not in claim:
                continue
            cited = claim[key]
            if not isinstance(cited, (list, tuple)):
                fail(claim_id, side, "", "malformed_citations")
                continue
            for record_id in cited:
                if not _text(record_id):
                    fail(claim_id, side, "", "malformed_record_id")
                    continue
                record = records_by_id.get(record_id)
                digest = _dict(record).get("sha256")
                pin = pins.get((claim_id, side, record_id))
                if not isinstance(record, Mapping):
                    fail(claim_id, side, record_id, "unknown_record")
                elif not _text(digest):
                    fail(claim_id, side, record_id, "invalid_record_digest")
                elif pin is None:
                    fail(claim_id, side, record_id, "pin_misplaced" if record_id in pinned_ids else "missing_pin")
                elif not _text(pin):
                    fail(claim_id, side, record_id, "invalid_pin")
                elif pin != digest:
                    fail(claim_id, side, record_id, "digest_mismatch")
    return errors
