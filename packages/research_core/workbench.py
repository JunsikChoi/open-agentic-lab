"""Read-only workbench, provenance graph, review queue and activity projections."""
from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any

from packages.discovery import candidates
from packages.discovery.catalogue import CRITERIA, REVIEW_CHECKS
from packages.discovery.translations import brief_text
from packages.providers import MAX_SUGGESTION_CHARS, _authorize_attempt, openai_compat, settings
from packages.providers.adapters import ROLES
from packages.research_core import camels_pilot, domains, evidence, variable_stars_pilot, workflow
from packages.research_core.protocol import ARTIFACT_KINDS, EXAMPLE_INPUTS, OUTCOMES, STAGES
from packages.research_core.store import SCHEMA_VERSION, LabError, Store
from packages.research_core.workspace import analysis_stage_action, workspace_snapshot
from workers import camels_kr


def lab_summary(store: Store, *, check_llama: bool = False,
                exchange: openai_compat.Exchange | None = None) -> dict[str, Any]:
    """Return operational status, supported domains, role catalog, provider settings and budget limits.

    ``check_llama`` probes the configured provider endpoint with one credential-free GET of its model
    listing, and only when that endpoint is on loopback.
    """
    config = settings.effective(store)
    endpoint = openai_compat.parse_endpoint(config["endpoint_url"], allow_remote=config["allow_remote"])
    llama_status: dict[str, Any] = {"checked": False, "reachable": None, "endpoint": endpoint.url,
                                    "remote": endpoint.remote, "models": []}
    if check_llama:
        llama_status = openai_compat.probe(endpoint, exchange=exchange or openai_compat.http_exchange)
        if llama_status["reachable"]:
            llama_status["http_status"] = 200

    try:
        stars_dev = variable_stars_pilot.prepared_development(store.directory)
        stars_res = variable_stars_pilot.prepared_reserved(store.directory)
    except OSError:
        stars_dev, stars_res = [], []

    return {
        "name": "Open Agentic Lab",
        "mode": "local",
        "api_version": 1,
        "schema_version": SCHEMA_VERSION,
        "data_dir": str(store.directory),
        "domains": list(store.allowed_domains()),
        "domain_registry": domains.registry(store),
        "stages": list(STAGES),
        "outcomes": list(OUTCOMES),
        "review_checks": list(REVIEW_CHECKS),
        "feasibility_criteria": list(CRITERIA),
        "roles": [
            {
                "id": role_id,
                "stage": role.stage,
                "input_stage": role.input_stage,
                "mock_model": role.model,
                "instruction": role.instruction,
            }
            for role_id, role in ROLES.items()
        ],
        "quotas": {
            "max_project_calls": config["max_project_calls"],
            "max_role_calls": config["max_role_calls"],
            "max_suggestion_chars": MAX_SUGGESTION_CHARS,
        },
        "provider_settings": config,
        "llama_server": llama_status,
        "variable_stars_prepared": {"development": stars_dev, "reserved": stars_res},
    }


def enriched_candidates(store: Store, *, query: str = "", domain: str | None = None) -> list[dict[str, Any]]:
    """Return versioned public candidates with KO/EN copy and private triage history.

    The bundled catalogue covers only built-in domains; a registered custom domain has no public briefs.
    """
    if domain is not None and domain not in domains.DOMAINS:
        if domain not in store.allowed_domains():
            raise LabError("Unknown research domain")
        return []
    all_items = candidates(domain=domain)
    needle = query.strip().casefold()
    results: list[dict[str, Any]] = []
    for item in all_items:
        ko = brief_text(item, "ko")
        en = brief_text(item, "en")
        if needle:
            haystack = [
                item["id"], item["domain"], item["source_id"],
                *(item[field] for field in ("title", "question", "known_gap", "source_title")),
                *(ko[field] for field in ("title", "question", "known_gap", "source_title")),
            ]
            if not any(needle in value.casefold() for value in haystack):
                continue
        history = store.triage_history(item["id"])
        results.append({
            **item,
            "localized": {"en": en, "ko": ko},
            "triage_history": history,
            "triage_revision": len(history),
            "triage_status": history[-1]["decision"] if history else "unreviewed",
            "linked_project_ids": [entry["project_id"] for entry in history if entry.get("project_id")],
        })
    return results


def record_standings(project: dict, records: list[dict], active: dict, accepted: dict) -> dict[str, str]:
    """Compute canonical standing codes for every immutable record in a project."""
    current = {r["id"] for r in active.values()}
    receipts = {r["payload"]["request_id"] for r in records if r["kind"] == "provider_run"}
    last_stage_action = next(
        (r for r in reversed(records) if r["kind"] in ("artifact", "run", "gate_decision", "revision")),
        None,
    )
    standings: dict[str, str] = {}
    for record in records:
        kind, payload = record["kind"], record["payload"]
        if kind in ("artifact", "run"):
            standings[record["id"]] = "current_input" if record["id"] in current else "historical"
        elif kind == "gate_decision":
            if payload["decision"] == "accepted":
                subject = accepted.get(payload["from_stage"])
                valid = bool(
                    subject
                    and payload["artifact"] == {"id": subject["id"], "sha256": subject["sha256"]}
                    and payload["expected_revision"] + 1 == record["revision"]
                )
            else:
                valid = record == last_stage_action and project["status"] == payload["decision"]
            standings[record["id"]] = "current_decision" if valid else "historical_decision"
        elif kind == "provider_reservation":
            standings[record["id"]] = "receipt_recorded" if payload["request_id"] in receipts else "awaiting_receipt"
        elif kind == "provider_run":
            standings[record["id"]] = (
                "stale_discarded" if payload.get("status") == "stale" else payload.get("status", "recorded")
            )
        elif kind == "export_approval":
            valid = (
                project["revision"] == payload["approved_revision"] == record["revision"]
                and project["status"] == "approved"
            )
            standings[record["id"]] = "current_export_approval" if valid else "expired_export_approval"
        elif kind == "reproduction_report":
            analysis = accepted.get("analysis")
            current_run = bool(analysis and payload.get("analysis") == {"id": analysis["id"], "sha256": analysis["sha256"]})
            standings[record["id"]] = "current_lineage" if current_run else "historical_lineage"
        elif kind == "reserved_evaluation":
            analysis = accepted.get("analysis")
            current_run = bool(analysis and payload.get("development_run") == {"id": analysis["id"],
                                                                                "sha256": analysis["sha256"]})
            standings[record["id"]] = "current_lineage" if current_run else "historical_lineage"
        else:
            standings[record["id"]] = "recorded"
    return standings


def evidence_level(active: dict, accepted: dict, records: list[dict] | tuple = ()) -> dict[str, Any]:
    """Derive truthful evidence level strictly from reviewed records (see ``evidence.evidence_level``)."""
    return evidence.evidence_level(active, accepted, records)


def provider_accounting(records: list[dict], limits: tuple[int, int] | None = None) -> dict[str, Any]:
    """Compute truthful provider call counts and fee totals without fabricating costs."""
    max_project, max_role = limits or settings._limit_defaults()
    receipts_by_req = {r["payload"]["request_id"]: r["payload"] for r in records if r["kind"] == "provider_run"}
    receipts_by_res = {
        r["payload"]["reservation_id"]: r
        for r in records
        if r["kind"] == "provider_run" and "reservation_id" in r["payload"]
    }
    attempts = [
        receipts_by_res.get(r["id"], r)
        for r in records
        if r["kind"] == "provider_reservation"
        or (r["kind"] == "provider_run" and "reservation_id" not in r["payload"])
    ]
    by_role: dict[str, int] = {role: 0 for role in ROLES}
    for attempt in attempts:
        role = attempt["payload"].get("role")
        if role in by_role:
            by_role[role] += 1

    outstanding = sum(
        1
        for r in records
        if r["kind"] == "provider_reservation" and r["payload"]["request_id"] not in receipts_by_req
    )
    fees = [r.get("actual_cost_usd") for r in receipts_by_req.values()]
    cost_known = not outstanding and bool(fees) and all(type(fee) in (int, float) for fee in fees)
    return {
        "total_calls": len(attempts),
        "max_project_calls": max_project,
        "by_role": by_role,
        "max_role_calls": max_role,
        "outstanding_reservations": outstanding,
        "cost_known": cost_known,
        "total_cost_usd": sum(fees) if cost_known else None,
    }


def _node_label(record: dict) -> str:
    kind = record["kind"]
    payload = record["payload"]
    if kind == "project_created":
        return "Project created"
    if kind == "artifact":
        return payload.get("artifact_kind", "artifact").replace("_", " ").capitalize()
    if kind == "run":
        method_id = ((payload.get("result") or {}).get("method") or {}).get("id")
        if method_id == evidence.CAMELS_METHOD_ID:
            return f"CAMELS-KR run ({payload.get('status', '')})"
        if method_id == evidence.VARIABLE_STARS_METHOD_ID:
            return f"Variable-stars run ({payload.get('status', '')})"
        if method_id == "oal.fixture.mae" or payload.get("evidence_class") == "demo":
            return f"Synthetic fixture ({payload.get('status', '')})"
        return f"Analysis run ({payload.get('status', '')})"
    if kind == "gate_decision":
        return f"{payload.get('gate', 'Gate')} · {payload.get('decision', '')}"
    if kind == "revision":
        return f"Reopened → {payload.get('stage', '')}"
    if kind == "provider_reservation":
        return f"{payload.get('role', 'agent')} (reserved)"
    if kind == "provider_run":
        return f"{payload.get('role', 'agent')} ({payload.get('status', '')})"
    if kind == "export_approval":
        return "Local export approval"
    if kind == "reproduction_report":
        return f"Reproduction ({payload.get('outcome', '')})"
    if kind == "reserved_evaluation":
        method_id = ((payload.get("result") or {}).get("method") or {}).get("id")
        if method_id == evidence.VARIABLE_STARS_METHOD_ID:
            return f"Reserved-sample evaluation ({payload.get('status', '')})"
        return f"Reserved-basin evaluation ({payload.get('status', '')})"
    return kind


def _node_stage(kind: str) -> str:
    if kind == "export_approval":
        return "ready"
    if kind in ("reproduction_report", "reserved_evaluation"):
        return "validation"
    return "origin"


def build_provenance_graph(records: list[dict], standings: dict[str, str]) -> dict[str, Any]:
    """Build a typed provenance DAG of all records and their verified references."""
    by_id = {record["id"]: record for record in records}
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    seen_edges: set[tuple[str, str, str]] = set()

    def add_edge(source_id: str, target_id: str, relation: str) -> None:
        key = (source_id, target_id, relation)
        if source_id in by_id and target_id in by_id and key not in seen_edges:
            seen_edges.add(key)
            edges.append({"from": source_id, "to": target_id, "relation": relation})

    def valid_ref(ref: Any) -> str | None:
        if isinstance(ref, dict):
            target_id = ref.get("id")
            if isinstance(target_id, str) and (target := by_id.get(target_id)):
                if ref.get("sha256") is None or ref.get("sha256") == target["sha256"]:
                    return target_id
        return None

    root_id = next((r["id"] for r in records if r["kind"] == "project_created"), None)
    for record in records:
        rid = record["id"]
        payload = record["payload"]
        nodes.append({
            "id": rid,
            "kind": record["kind"],
            "revision": record["revision"],
            "stage": payload.get("stage") or payload.get("from_stage") or _node_stage(record["kind"]),
            "label": _node_label(record),
            "status": payload.get("status") or payload.get("decision") or payload.get("outcome"),
            "standing": standings.get(rid, "recorded"),
            "evidence_class": payload.get("evidence_class"),
            "actor": payload.get("actor"),
            "created_at": record["created_at"],
            "sha256": record["sha256"],
        })
        if record["kind"] == "artifact" and payload.get("stage") == "literature" and root_id:
            add_edge(root_id, rid, "derived_from")
        for ref in payload.get("depends_on") or ():
            if src := valid_ref(ref):
                add_edge(src, rid, "derived_from")
        for ref in payload.get("inputs") or ():
            if src := valid_ref(ref):
                add_edge(src, rid, "informs")
        if src := valid_ref(payload.get("supersedes")):
            add_edge(src, rid, "supersedes")
        if src := valid_ref(payload.get("artifact")):
            add_edge(src, rid, "reviewed_by")
        if src := valid_ref(payload.get("claim_basis")):
            add_edge(src, rid, "supports")
        if src := valid_ref(payload.get("draft")):
            add_edge(src, rid, "approves")
        for claim in payload.get("claim_refs") or ():
            if not isinstance(claim, dict):
                continue
            for relation in ("supports", "contradicts"):
                for ref in claim.get(relation) or ():
                    if src := valid_ref(ref):
                        add_edge(src, rid, relation)
        if record["kind"] == "reproduction_report" and (target := valid_ref(payload.get("analysis"))):
            outcome = payload.get("outcome")
            add_edge(target, rid, "reproduces" if outcome in ("reproduced", "partially_reproduced") else "contradicts")
        if record["kind"] == "reserved_evaluation" and (src := valid_ref(payload.get("development_run"))):
            add_edge(src, rid, "evaluated_by")
        if res_id := payload.get("reservation_id"):
            if isinstance(res_id, str):
                add_edge(res_id, rid, "completes")

    return {"nodes": nodes, "edges": edges}


def _eligible_role(project: dict, accepted: dict, records: list[dict], accounting: dict,
                   allowed: tuple[str, ...] = domains.DOMAINS) -> dict[str, Any] | None:
    if project["domain"] not in allowed or project["status"] not in ("draft", "review_pending", "changes_requested"):
        return None
    limits = (accounting["max_project_calls"], accounting["max_role_calls"])
    for role_id, route in ROLES.items():
        evidence = accepted.get(route.input_stage)
        if route.stage != project["stage"] or not evidence or evidence["kind"] != "artifact":
            continue
        inputs = [{key: evidence[key] for key in ("id", "revision", "sha256")}]
        retry_of = None
        can_invoke = True
        blocked_reason = None

        # Detect whether a failed/stale/expired prior attempt requires retry_of.
        receipts = {
            r["payload"]["reservation_id"]: r
            for r in records
            if r["kind"] == "provider_run" and "reservation_id" in r["payload"]
        }
        attempts = [
            receipts.get(r["id"], r)
            for r in records
            if r["kind"] == "provider_reservation"
            or (r["kind"] == "provider_run" and "reservation_id" not in r["payload"])
        ]
        role_runs = [item for item in attempts if item["payload"].get("role") == role_id]
        latest = next((item for item in reversed(role_runs) if item["payload"].get("inputs") == inputs), None)
        if latest and latest["payload"].get("status") in ("failed", "reserved", "stale"):
            retry_of = latest["id"]

        try:
            _authorize_attempt(records, role_id, inputs, retry_of, limits)
        except LabError as exc:
            can_invoke = False
            blocked_reason = str(exc)

        return {
            "role": role_id,
            "stage": route.stage,
            "input_stage": route.input_stage,
            "input_record_id": evidence["id"],
            "mock_model": route.model,
            "instruction": route.instruction,
            "can_invoke": can_invoke,
            "blocked_reason": blocked_reason,
            "retry_of": retry_of,
            "remaining_role_calls": max(0, limits[1] - accounting["by_role"].get(role_id, 0)),
            "remaining_project_calls": max(0, limits[0] - accounting["total_calls"]),
        }
    return None


def _stage_templates(project: dict, stage: str) -> dict[str, Any]:
    templates: dict[str, Any] = {}
    if stage in EXAMPLE_INPUTS:
        templates["fixture"] = EXAMPLE_INPUTS[stage]
    if project["domain"] == "hydrology":
        if stage == "literature":
            templates["camels"] = camels_pilot.literature()
        elif stage == "hypothesis":
            templates["camels"] = camels_pilot.hypothesis()
        elif stage == "data":
            templates["camels"] = camels_pilot.manifest(datetime.now(UTC).date().isoformat())
    if project["domain"] == "observational_astronomy":
        if stage == "literature":
            templates["variable_stars"] = variable_stars_pilot.literature()
        elif stage == "hypothesis":
            templates["variable_stars"] = variable_stars_pilot.hypothesis()
    return templates


def _eligible_analysis_methods(store: Store, project: dict, accepted: dict) -> list[dict[str, Any]]:
    methods: list[dict[str, Any]] = []
    if project["stage"] != "analysis":
        return methods
    fixture_ok = True
    fixture_reason = None
    try:
        workflow.validate_fixture_inputs(accepted)
    except (LabError, KeyError, OSError) as exc:
        fixture_ok = False
        fixture_reason = str(exc)
    methods.append({
        "id": "fixture",
        "method_id": "oal.fixture.mae",
        "label_en": "Synthetic MAE comparison fixture",
        "label_ko": "합성 데이터 MAE 비교 검산",
        "eligible": fixture_ok,
        "reason": fixture_reason,
        "evidence_class": "demo",
    })

    camels_ok = True
    camels_reason = None
    try:
        camels_pilot.validate_inputs(project, accepted)
        raw = camels_pilot.read_member(camels_pilot.snapshot_path(store.directory))
        if hashlib.sha256(raw).hexdigest() != camels_kr.MEMBER_SHA256:
            raise LabError("local CAMELS-KR file checksum does not match the pinned development member")
    except (LabError, KeyError, OSError) as exc:
        camels_ok = False
        camels_reason = str(exc)
    methods.append({
        "id": "camels-run",
        "method_id": evidence.CAMELS_METHOD_ID,
        "label_en": "CAMELS-KR development monthly median",
        "label_ko": "CAMELS-KR 개발 표본 월별 중앙값 비교",
        "eligible": camels_ok,
        "reason": camels_reason,
        "evidence_class": "development_estimate",
    })

    stars_ok = True
    stars_reason = None
    try:
        variable_stars_pilot.validate_inputs(project, accepted)
        sha = accepted["data"]["payload"]["content"]["sha256"]
        raw = variable_stars_pilot._read(variable_stars_pilot.snapshot_path(store.directory, sha))
        if hashlib.sha256(raw).hexdigest() != sha:
            raise LabError("prepared variable-star file checksum does not match the approved manifest")
    except (LabError, KeyError, OSError) as exc:
        stars_ok = False
        stars_reason = str(exc)
    methods.append({
        "id": "variable-stars-run",
        "method_id": evidence.VARIABLE_STARS_METHOD_ID,
        "label_en": "Variable-stars cross-survey phase template",
        "label_ko": "변광성 교차 서베이 위상 템플릿 비교",
        "eligible": stars_ok,
        "reason": stars_reason,
        "evidence_class": "development_estimate",
    })
    return methods


def _record_summary(record: dict, standings: dict[str, str],
                    records: list[dict] | tuple[dict, ...] = ()) -> dict[str, Any]:
    payload = record["payload"]
    return {
        "id": record["id"],
        "kind": record["kind"],
        "stage": payload.get("stage") or _node_stage(record["kind"]),
        "label": _node_label(record),
        "revision": record["revision"],
        "sha256": record["sha256"],
        "standing": standings.get(record["id"], "recorded"),
        "evidence_class": payload.get("evidence_class"),
        "status": payload.get("status") or payload.get("outcome"),
        "synthetic": evidence.is_synthetic_lineage({"record": record}, records),
    }


def workbench_claims(records: list[dict], active: dict, standings: dict[str, str]) -> list[dict[str, Any]]:
    """Claims of the active manuscript, each with resolved evidence and counter-evidence summaries."""
    by_id = {record["id"]: record for record in records}
    claims = []
    for claim in evidence.normalize_claims(active.get("manuscript")):
        enriched = dict(claim)
        for key, target in (("evidence_ids", "evidence_records"), ("counter_evidence_ids", "counter_evidence_records")):
            enriched[target] = [_record_summary(by_id[rid], standings, records) if rid in by_id
                                else {"id": rid, "kind": None, "standing": "unresolved"}
                                for rid in claim.get(key) or ()]
        claims.append(enriched)
    return claims


def workbench_reproductions(records: list[dict], accepted: dict) -> list[dict[str, Any]]:
    """Every recorded reproduction, newest first, marked by whether it covers the accepted analysis."""
    analysis = accepted.get("analysis")
    current = {r["id"] for r in evidence.current_reproductions(records, analysis)}
    items = []
    for record in records:
        if record["kind"] != "reproduction_report":
            continue
        payload = record["payload"]
        items.append({
            "id": record["id"], "revision": record["revision"], "created_at": record["created_at"],
            "sha256": record["sha256"], "actor": payload["actor"], "reproducer": payload["reproducer"],
            "analysis_record_id": payload["analysis"]["id"], "outcome": payload["outcome"],
            "independent_data": payload["independent_data"], "method_sha256": payload["method_sha256"],
            "dataset_sha256": payload["dataset_sha256"],
            "method_matches_original": payload["method_matches_original"],
            "dataset_matches_original": payload["dataset_matches_original"],
            "metrics": payload["metrics"], "original_metrics": payload.get("original_metrics"),
            "notes": payload["notes"], "evidence_class": payload["evidence_class"],
            "current_lineage": record["id"] in current,
        })
    return items[::-1]


def workbench_reserved_evaluations(records: list[dict], accepted: dict) -> list[dict[str, Any]]:
    """Every reserved-gauge attempt, newest first, including failed and superseded-lineage ones."""
    current = {r["id"] for r in evidence.lineage_reserved_evaluations(records, accepted.get("analysis"))}
    items = []
    for record in records:
        if record["kind"] != "reserved_evaluation":
            continue
        payload = record["payload"]
        result = payload.get("result") or {}
        items.append({
            "id": record["id"], "revision": record["revision"], "created_at": record["created_at"],
            "sha256": record["sha256"], "actor": payload["actor"], "status": payload["status"],
            "error": payload.get("error"), "development_run_id": payload["development_run"]["id"],
            "reserved_sha256": payload["reserved_sha256"], "evidence_class": payload["evidence_class"],
            "current_lineage": record["id"] in current, "lab_prior_uses": payload.get("lab_prior_uses", []),
            "metrics": result.get("metrics"), "paired_days": result.get("paired_days"),
            "coverage": result.get("coverage"), "fallback_months": result.get("fallback_months"),
            "frozen_monthly_medians": result.get("frozen_monthly_medians"),
            "frozen_pooled_median": result.get("frozen_pooled_median"),
            "reserved_dataset": result.get("reserved_dataset"),
            "method": result.get("method"),
            "rule": result.get("rule"),
        })
    return items[::-1]


def _reserved_action(store: Store, project: dict, records: list[dict]) -> dict[str, Any] | None:
    """Offer the separately confirmed reserved-sample route for CAMELS-KR or variable-stars studies."""
    if project["domain"] == "hydrology":
        reason = workflow.reserved_evaluation_blocker(project, records)
        try:
            prepared = camels_pilot.prepared_reserved(store.directory)
        except OSError:
            prepared = []
        if reason is None and not prepared:
            reason = "prepare the reserved gauge with camels-prepare-reserved first"
        return {
            "method": "camels-eval-reserved",
            "label_en": "CAMELS-KR reserved-basin evaluation (single use)",
            "label_ko": "CAMELS-KR 예비 유역 평가 (1회 한정)",
            "eligible": reason is None,
            "reason": reason,
            "requires_confirmation": "confirm_reserved_once",
            "prepared_reserved_sha256": prepared,
            "evidence_class": "independent_evaluation",
        }
    if project["domain"] == "observational_astronomy":
        reason = workflow.variable_stars_reserved_evaluation_blocker(project, records)
        try:
            prepared = variable_stars_pilot.prepared_reserved(store.directory)
        except OSError:
            prepared = []
        if reason is None and not prepared:
            reason = "prepare the reserved sample with stars-prepare-reserved first"
        return {
            "method": "variable-stars-eval-reserved",
            "label_en": "Variable-stars reserved-sample evaluation (single use)",
            "label_ko": "변광성 예비 표본 평가 (1회 한정)",
            "eligible": reason is None,
            "reason": reason,
            "requires_confirmation": "confirm_reserved_once",
            "prepared_reserved_sha256": prepared,
            "evidence_class": "independent_evaluation",
        }
    return None


def project_workbench(store: Store, project_id: str) -> dict[str, Any]:
    """Build the complete single-fetch workbench state for one project."""
    project, records = store.read_project(project_id)
    active = workflow.current_artifacts(records)
    accepted = workflow.accepted_inputs(records)
    standings = record_standings(project, records, active, accepted)
    level = evidence_level(active, accepted, records)
    accounting = provider_accounting(records, settings.limits(store))
    stage_index = STAGES.index(project["stage"])

    stages = []
    for index, stage in enumerate(STAGES):
        gate = None if stage == "ready" else f"G{index + 1}"
        if stage in accepted:
            state = "accepted"
        elif index == stage_index:
            state = project["status"]
        elif index < stage_index:
            state = "completed"
        else:
            state = "locked"
        stages.append({
            "id": stage,
            "index": index + 1,
            "gate": gate,
            "artifact_kind": ARTIFACT_KINDS.get(stage),
            "state": state,
            "active_record_id": active[stage]["id"] if stage in active else None,
            "accepted_record_id": accepted[stage]["id"] if stage in accepted else None,
        })

    analysis_action = analysis_stage_action(store.directory, project, records) if project["stage"] == "analysis" else None
    export_kind, export_reason = None, None
    if project["stage"] != "ready":
        export_reason = "Local export becomes available after G1–G7 acceptance."
    else:
        try:
            export_kind = workflow.release_kind(project, records)
        except LabError as exc:
            export_reason = str(exc)
    approved = bool(export_kind and project["status"] == "approved")
    export_state = {
        "eligible": export_kind is not None,
        "kind": export_kind,
        "scope": "local_export_only",
        "approved": approved,
        "can_approve": bool(export_kind and not approved),
        "can_export": approved,
        "reason": export_reason,
    }

    enriched_records = [{**r, "standing": standings.get(r["id"], "recorded")} for r in records]
    return {
        "project": project,
        "evidence": level,
        "accounting": accounting,
        "stages": stages,
        "active_by_stage": {stage: rec["id"] for stage, rec in active.items()},
        "accepted_by_stage": {stage: rec["id"] for stage, rec in accepted.items()},
        "analysis": {
            "action": analysis_action,
            "methods": _eligible_analysis_methods(store, project, accepted),
        },
        "export": export_state,
        "available_role": _eligible_role(project, accepted, records, accounting, store.allowed_domains()),
        "templates": _stage_templates(project, project["stage"]),
        "records": enriched_records,
        "graph": build_provenance_graph(records, standings),
        "claims": workbench_claims(records, active, standings),
        "reproductions": workbench_reproductions(records, accepted),
        "reserved_evaluations": workbench_reserved_evaluations(records, accepted),
        "reserved_evaluation_action": _reserved_action(store, project, records),
    }


def review_queue(store: Store) -> dict[str, Any]:
    """Return every item currently awaiting a scoped human review decision."""
    snap = workspace_snapshot(store)
    gate_reviews: list[dict[str, Any]] = []
    export_reviews: list[dict[str, Any]] = []
    candidate_reviews: list[dict[str, Any]] = []

    for proj in snap["projects"]:
        if proj["status"] == "review_pending":
            project, records = store.read_project(proj["id"])
            active = workflow.current_artifacts(records)
            subject = active.get(project["stage"])
            gate_index = STAGES.index(project["stage"]) + 1
            gate_reviews.append({
                "project_id": project["id"],
                "project_title": project["title"],
                "domain": project["domain"],
                "revision": project["revision"],
                "stage": project["stage"],
                "gate": f"G{gate_index}",
                "updated_at": project["updated_at"],
                "subject_record": subject,
            })
        elif proj["stage"] == "ready" and proj["next_action"] == "review_export":
            export_reviews.append({
                "project_id": proj["id"],
                "project_title": proj["title"],
                "domain": proj["domain"],
                "revision": proj["revision"],
                "stage": proj["stage"],
                "status": proj["status"],
                "updated_at": proj["updated_at"],
            })

    for item in snap["inputs"]:
        if item["next_action"] in ("review_candidate", "check_input"):
            candidate_reviews.append({
                "input_id": item["id"],
                "candidate_id": item["candidate_id"],
                "domain": item["domain"],
                "title": item["title"],
                "state": item["state"],
                "next_action": item["next_action"],
            })

    return {
        "gate_reviews": gate_reviews,
        "export_reviews": export_reviews,
        "candidate_reviews": candidate_reviews,
        "total": len(gate_reviews) + len(export_reviews) + len(candidate_reviews),
    }


def activity_feed(store: Store, *, limit: int = 100) -> list[dict[str, Any]]:
    """Return chronological audit entries across all projects in the local lab."""
    events: list[dict[str, Any]] = []
    with store._session() as conn:
        rows = conn.execute(
            """
            SELECT s.document FROM snapshots s JOIN
            (SELECT project_id, MAX(revision) AS revision FROM snapshots GROUP BY project_id) latest
            USING(project_id, revision) ORDER BY s.project_id
            """
        )
        projects = {doc["id"]: doc for doc in (json.loads(row["document"]) for row in rows)}
        for project_id, project in projects.items():
            for record in store._records(conn, project_id):
                payload = record["payload"]
                events.append({
                    "id": record["id"],
                    "project_id": project_id,
                    "project_title": project["title"],
                    "domain": project["domain"],
                    "revision": record["revision"],
                    "kind": record["kind"],
                    "label": _node_label(record),
                    "stage": payload.get("stage") or payload.get("from_stage") or _node_stage(record["kind"]),
                    "actor": payload.get("actor"),
                    "status": payload.get("status") or payload.get("decision") or payload.get("outcome"),
                    "evidence_class": payload.get("evidence_class"),
                    "created_at": record["created_at"],
                    "sha256": record["sha256"],
                })
    events.sort(key=lambda item: (item["created_at"], item["id"]), reverse=True)
    return events[:limit]
