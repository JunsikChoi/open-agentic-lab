"""Evidence level, claim normalization and verification records derived only from the journal.

The workbench and the empirical export bundle both use these functions, so a displayed label and an
exported label cannot drift. Every result is a pure function of immutable records.
"""
from __future__ import annotations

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
