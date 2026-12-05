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
_MAX_DEPTH = 32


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


def _numeric_metrics(value: Any) -> bool:
    """A non-empty dict whose every value is a finite real number (``bool`` excluded)."""
    return isinstance(value, Mapping) and bool(value) and all(
        isinstance(metric, (int, float)) and not isinstance(metric, bool) and math.isfinite(metric)
        for metric in value.values())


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


def is_synthetic_lineage(active: Mapping[str, dict], records: Sequence[dict] = ()) -> bool:
    """True when the study is a synthetic walkthrough, independently of any relabeled evidence class.

    Checks ``_is_demo`` and also scans every active record and every record passed in ``records`` for the
    bundled fixture digest, the ``oal.demo.v1`` identifier, the fixture method or simulated-data flags.
    """
    try:
        if isinstance(active, Mapping) and _is_demo(active):
            return True
    except (TypeError, KeyError, AttributeError):
        pass  # a malformed slot must not hide a marker in another slot; fall through to the tolerant scan
    return any(_has_synthetic_marker(record) for record in (*_records(active), *_records(records)))


def _pinned_run_inputs(payload: Mapping[str, Any], accepted: Mapping[str, Any]) -> bool:
    """The run's recorded hypothesis and data refs equal the currently accepted ones."""
    expected = {stage: _ref(accepted.get(stage)) for stage in ("hypothesis", "data")}
    if None in expected.values():
        return False
    recorded: set[tuple[str, str]] = set()
    for key in ("depends_on", "inputs"):
        items = payload.get(key)
        if isinstance(items, (list, tuple)):
            recorded.update(ref for ref in map(_ref, items) if ref is not None)
    for stage in ("hypothesis", "data"):
        if stage in payload:
            explicit = _ref(payload[stage])
            if explicit != expected[stage]:
                return False
            recorded.add(explicit)
    return expected["hypothesis"] in recorded and expected["data"] in recorded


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


def is_measured_evidence_record(record: Mapping[str, Any], active: Mapping[str, dict],
                                accepted: Mapping[str, dict], records: Sequence[dict] = ()) -> bool:
    """Whether ``record`` is a succeeded, attributed, lineage-pinned measurement on non-synthetic data.

    Only ``MEASURED_KIND_CLASS_PAIRS`` qualify. A run must pin the accepted hypothesis and data refs (a repeat
    on identical pinned inputs qualifies; a run on discarded or reopened inputs does not). A reserved
    evaluation must reference the accepted, itself qualifying, development run.
    """
    try:
        if not isinstance(record, Mapping) or not isinstance(accepted, Mapping):
            return False
        # The accepted records are exactly the inputs the candidate pins, so they are scanned too.
        if is_synthetic_lineage(active, (*_records(records), *_records(accepted), record)):
            return False
        return _measured(record, accepted)
    except (TypeError, KeyError, AttributeError, ValueError, RecursionError):
        return False


def _has_text_leaf(value: Any, depth: int = 0) -> bool:
    if depth > _MAX_DEPTH:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, Mapping):
        return any(_has_text_leaf(item, depth + 1) for item in value.values())
    if isinstance(value, (list, tuple)):
        return any(_has_text_leaf(item, depth + 1) for item in value)
    return False


def is_usable_model_proposal(record: Mapping[str, Any]) -> bool:
    """A succeeded ``provider_run`` receipt with at least one non-blank text leaf in its output.

    Pending reservations, ``failed``, ``stale``/``stale_discarded`` receipts (even with retained text) and
    empty or blank output are never an active proposal. A usable proposal is still a suggestion, not evidence.
    """
    payload = _payload(record)
    if payload is None or record.get("kind") != "provider_run" or payload.get("status") != "succeeded":
        return False
    return _has_text_leaf(payload.get("output")) or _has_text_leaf(payload.get("suggestion"))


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

    A pin recorded for another claim or for the opposite side never satisfies a citation. Each problem is
    reported once as ``{"claim_id", "side", "record_id", "reason"}``.
    """
    pins = pins if isinstance(pins, Mapping) else {}
    records_by_id = records_by_id if isinstance(records_by_id, Mapping) else {}
    pinned_ids = {key[2] for key in pins if isinstance(key, tuple) and len(key) == 3}
    errors: list[dict[str, str]] = []
    seen: set[tuple[str, str, str]] = set()

    def fail(claim_id: str, side: str, record_id: str, reason: str) -> None:
        if (claim_id, side, record_id) not in seen:
            seen.add((claim_id, side, record_id))
            errors.append({"claim_id": claim_id, "side": side, "record_id": record_id, "reason": reason})

    for claim in claims if isinstance(claims, (list, tuple)) else ():
        if not isinstance(claim, Mapping) or not isinstance(claim.get("id"), str):
            fail("", "", "", "malformed_claim")
            continue
        claim_id = claim["id"]
        for side, key in _SIDE_KEYS:
            cited = claim.get(key) or ()
            if not isinstance(cited, (list, tuple)):
                fail(claim_id, side, "", "malformed_citations")
                continue
            for record_id in cited:
                if not isinstance(record_id, str):
                    fail(claim_id, side, "", "malformed_record_id")
                    continue
                digest = _dict(records_by_id.get(record_id)).get("sha256")
                pin = pins.get((claim_id, side, record_id))
                if not isinstance(digest, str):
                    fail(claim_id, side, record_id, "unknown_record")
                elif pin is None:
                    fail(claim_id, side, record_id, "pin_misplaced" if record_id in pinned_ids else "missing_pin")
                elif pin != digest:
                    fail(claim_id, side, record_id, "digest_mismatch")
    return errors
