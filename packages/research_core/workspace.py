"""Read-only portfolio of journaled studies, invocations and supported local inputs."""
from __future__ import annotations

import errno
import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import Literal, TypedDict

from workers import camels_kr

from . import camels_pilot, workflow
from .store import LabError, Store


class LocalizedText(TypedDict):
    en: str
    ko: str


class ObservationPeriod(TypedDict):
    role: str
    site: LocalizedText
    start: str
    end: str
    observed_days: int | None
    expected_days: int | None


InputState = Literal["prepared", "missing", "invalid", "unavailable"]
LinkBasis = Literal["candidate", "manifest", "candidate_and_manifest"]


class LinkedProject(TypedDict):
    id: str
    title: str
    basis: LinkBasis


class InputSource(TypedDict):
    id: str
    candidate_id: str
    domain: str
    title: LocalizedText
    state: InputState
    source_url: str
    source_title: str
    license: str
    units: str
    sha256: str
    bytes: int
    periods: list[ObservationPeriod]


class WorkspaceInput(InputSource):
    projects: list[LinkedProject]
    analysis_run_count: int | None
    triage_decision: str | None
    next_action: str


class WorkspaceProject(TypedDict):
    id: str
    title: str
    domain: str
    question: str
    revision: int
    stage: str
    status: str
    updated_at: str
    next_action: str


class WorkspaceManifest(TypedDict):
    project_id: str
    project_title: str
    record_id: str
    identifier: str | None
    units: str | None
    kind: str | None
    revision: int
    accepted: bool


class WorkspaceRun(TypedDict):
    record_id: str
    project_id: str
    project_title: str
    kind: Literal["analysis", "agent"]
    role: str
    status: str
    created_at: str
    provider: str | None
    model: str | None
    evidence_class: str | None


class WorkspaceCounts(TypedDict):
    projects: int
    awaiting_review: int
    prepared_inputs: int
    unlinked_prepared_inputs: int
    runs: int


class WorkspaceSnapshot(TypedDict):
    schema_version: Literal[1]
    projects: list[WorkspaceProject]
    inputs: list[WorkspaceInput]
    manifests: list[WorkspaceManifest]
    runs: list[WorkspaceRun]
    counts: WorkspaceCounts


@dataclass(frozen=True)
class InputAdapter:
    """Describe locally prepared material and identify project manifests for the same source."""
    inspect: Callable[[Path], InputSource]
    matches_manifest: Callable[[dict], bool]
    validate_method: Callable[[dict, dict], None] | None = None


@lru_cache(maxsize=1)
def _known_camels_coverage(raw: bytes) -> dict:
    # This adapter accepts exactly one immutable public member. Failed inspections are never cached.
    return camels_kr.inspect_development(raw)["coverage"]


_camels_lock = Lock()


def _camels_coverage(directory: Path) -> tuple[InputState, dict]:
    try:
        raw = camels_pilot.read_member(camels_pilot.snapshot_path(directory))
    except FileNotFoundError:
        return "missing", {}
    except LabError:
        return "invalid", {}
    except OSError as error:
        return ("invalid" if error.errno in (errno.ELOOP, errno.EISDIR) else "unavailable"), {}
    if hashlib.sha256(raw).hexdigest() != camels_kr.MEMBER_SHA256:
        return "invalid", {}
    try:
        # Recheck the bytes on every request; reuse the isolated inventory for equal bytes.
        with _camels_lock:
            return "prepared", _known_camels_coverage(raw)
    except camels_kr.PilotError:
        return "unavailable", {}


def _camels_input(directory: Path) -> InputSource:
    state, coverage = _camels_coverage(directory)
    han: LocalizedText = {"ko": "한강 · 정선 송계교 (1001620)", "en": "Han · Songgyegyo, Jeongseon (1001620)"}
    nakdong: LocalizedText = {"ko": "낙동강 · 봉화 도천교 (2001655)", "en": "Nakdong · Docheongyo, Bonghwa (2001655)"}
    periods: list[ObservationPeriod] = []
    for role, site, start, end in (
        ("training", han, "2016-01-01", "2019-12-31"),
        ("development_test", han, "2020-01-01", "2020-12-31"),
        ("reserved", nakdong, "2021-01-01", "2022-12-31"),
    ):
        counts = coverage.get(role, {})
        periods.append({"role": role, "site": site, "start": start, "end": end,
                        "observed_days": counts.get("observed_days"), "expected_days": counts.get("expected_days")})
    return {
        "id": "camels-kr-development", "candidate_id": "korean-streamflow", "domain": "hydrology",
        "title": {"ko": "CAMELS-KR 일 유량", "en": "CAMELS-KR daily streamflow"},
        "state": state, "source_url": camels_pilot.SOURCE, "source_title": "CAMELS-KR v1.1 · Zenodo",
        "license": "CC BY 4.0", "units": "mm/day", "sha256": camels_kr.MEMBER_SHA256,
        "bytes": camels_kr.MEMBER_BYTES, "periods": periods,
    }


def _camels_manifest(data: dict) -> bool:
    return (data.get("kind") == "public" and data.get("observation_type") == "observed"
            and data.get("sha256") == camels_kr.MEMBER_SHA256 and data.get("identifier") == camels_pilot.MEMBER
            and data.get("source") == camels_pilot.SOURCE)


INPUT_ADAPTERS = (InputAdapter(_camels_input, _camels_manifest, camels_pilot.validate_inputs),)


def _analysis_action(project: dict, artifacts: dict, source_at: Callable[[int], InputSource]) -> str:
    if not {"literature", "hypothesis", "data"} <= artifacts.keys():
        return "review_method"
    data = artifacts["data"]["payload"].get("content")
    if not isinstance(data, dict) or not isinstance(artifacts["hypothesis"]["payload"].get("content"), dict):
        return "review_method"
    if data.get("kind") == "demo":
        try:
            workflow.validate_fixture_inputs(artifacts)
        except (LabError, KeyError, OSError):
            return "review_method"
        return "run"
    for index, adapter in enumerate(INPUT_ADAPTERS):
        if not adapter.matches_manifest(data) or not adapter.validate_method:
            continue
        try:
            adapter.validate_method(project, artifacts)
        except (LabError, KeyError, OSError):
            # Another adapter can implement a different method for the same source.
            continue
        item = source_at(index)
        if item["domain"] == project["domain"]:
            return {"missing": "prepare_input", "prepared": "run"}.get(item["state"], "check_input")
    return "review_method"


def _project_action(project: dict, artifacts: dict, source_at: Callable[[int], InputSource]) -> str:
    status = project["status"]
    if status == "review_pending":
        return "review"
    if status in ("paused", "rejected"):
        return "reopen"
    if status == "changes_requested":
        return "revise"
    if project["stage"] == "ready":
        if status == "approved":
            return "export"
        analysis = artifacts.get("analysis")
        # A reviewed synthetic walkthrough or a reviewed empirical study can be approved for local export.
        if analysis and analysis["payload"].get("evidence_class") not in (None, "model_suggestion"):
            return "review_export"
        return "review_release_policy"
    return _analysis_action(project, artifacts, source_at) if project["stage"] == "analysis" else "prepare"


def analysis_stage_action(directory: Path, project: dict, records: list[dict]) -> str:
    """Use the detail page's journal snapshot, inspecting only the applicable source on demand."""
    def source_at(index: int) -> InputSource:
        return INPUT_ADAPTERS[index].inspect(directory)

    return _project_action(project, workflow.accepted_inputs(records), source_at)


def _runs(project: dict, records: list[dict]) -> list[WorkspaceRun]:
    completed = {r["payload"]["reservation_id"] for r in records
                 if r["kind"] == "provider_run" and "reservation_id" in r["payload"]}
    runs: list[WorkspaceRun] = []
    for record in records:
        if record["kind"] not in ("run", "provider_run", "provider_reservation") or record["id"] in completed:
            continue
        payload = record["payload"]
        runs.append({
            "record_id": record["id"], "project_id": project["id"], "project_title": project["title"],
            "kind": "analysis" if record["kind"] == "run" else "agent", "role": payload.get("role", ""),
            "status": payload["status"], "created_at": record["created_at"], "provider": payload.get("provider"),
            "model": payload.get("model"), "evidence_class": payload.get("evidence_class"),
        })
    return runs


def _analysis_manifests(records: list[dict]) -> list[dict | None]:
    """Resolve each attempt's original input even after a newer manifest supersedes it."""
    data = {(record["id"], record["sha256"]): record["payload"]["content"] for record in records
            if record["kind"] == "artifact" and record["payload"].get("stage") == "data"}
    manifests = []
    for record in records:
        if record["kind"] != "run":
            continue
        linked = []
        for ref in record["payload"].get("depends_on") or ():
            if isinstance(ref, dict) and isinstance(ref.get("id"), str) and isinstance(ref.get("sha256"), str):
                manifest = data.get((ref["id"], ref["sha256"]))
                if manifest is not None:
                    linked.append(manifest)
        manifests.append(linked[0] if len(linked) == 1 else None)
    return manifests


def _input_action(item: WorkspaceInput) -> str:
    if item["state"] == "missing":
        return "prepare_input"
    if item["state"] != "prepared":
        return "check_input"
    if item["projects"]:
        return "view_project"
    return {"deferred": "reconsider_deferred", "declined": "reconsider_declined"}.get(
        item["triage_decision"] or "", "review_candidate")


def workspace_snapshot(store: Store) -> WorkspaceSnapshot:
    """Read all current project snapshots and invocations under one SQLite read transaction.

    Files are verified separately from the journal. A candidate link requires an actual acceptance
    entry. Once a project declares a data manifest, use that manifest to resolve its dataset.
    """
    inputs: list[WorkspaceInput] = [
        {**adapter.inspect(store.directory), "projects": [], "analysis_run_count": 0,
         "triage_decision": None, "next_action": ""} for adapter in INPUT_ADAPTERS
    ]
    projects: list[WorkspaceProject] = []
    runs: list[WorkspaceRun] = []
    manifests: list[WorkspaceManifest] = []
    with store._session() as conn:
        accepted_projects = {}
        for item in inputs:
            rows = conn.execute("SELECT * FROM candidate_decisions WHERE candidate_id=? ORDER BY revision",
                                (item["candidate_id"],))
            decisions = [store._read_triage(row) for row in rows]
            accepted_projects[item["id"]] = {d["project_id"] for d in decisions if d["decision"] == "accepted"}
            item["triage_decision"] = decisions[-1]["decision"] if decisions else None

        rows = conn.execute("""
            SELECT s.document FROM snapshots s JOIN
            (SELECT project_id, MAX(revision) AS revision FROM snapshots GROUP BY project_id) latest
            USING(project_id, revision) ORDER BY s.project_id
        """)
        for row in rows:
            project = json.loads(row["document"])
            records = store._records(conn, project["id"])
            active = workflow.current_artifacts(records)
            accepted = workflow.accepted_inputs(records)
            action_inputs = accepted if project["stage"] == "analysis" else active
            projects.append({
                "id": project["id"], "title": project["title"], "domain": project["domain"],
                "question": project["question"], "revision": project["revision"], "stage": project["stage"],
                "status": project["status"], "updated_at": project["updated_at"],
                "next_action": _project_action(project, action_inputs, inputs.__getitem__),
            })
            runs.extend(_runs(project, records))
            manifest = active.get("data")
            if manifest:
                dataset = manifest["payload"]["content"]
                manifests.append({
                    "project_id": project["id"], "project_title": project["title"], "record_id": manifest["id"],
                    "identifier": dataset.get("identifier"), "units": dataset.get("units"), "kind": dataset.get("kind"),
                    "revision": manifest["revision"], "accepted": "data" in accepted,
                })
            used_datasets = _analysis_manifests(records)
            for adapter, item in zip(INPUT_ADAPTERS, inputs):
                if project["domain"] != item["domain"]:
                    continue
                if item["analysis_run_count"] is not None:
                    for data in used_datasets:
                        if data is None:
                            item["analysis_run_count"] = None
                            break
                        item["analysis_run_count"] += int(adapter.matches_manifest(data))
                candidate = project["id"] in accepted_projects[item["id"]]
                basis: LinkBasis
                if manifest:
                    if not adapter.matches_manifest(manifest["payload"]["content"]):
                        continue
                    basis = "candidate_and_manifest" if candidate else "manifest"
                elif candidate:
                    basis = "candidate"
                else:
                    continue
                item["projects"].append({"id": project["id"], "title": project["title"], "basis": basis})

    for item in inputs:
        item["next_action"] = _input_action(item)
    runs.sort(key=lambda run: (run["created_at"], run["record_id"]), reverse=True)
    return {
        "schema_version": 1, "projects": projects, "inputs": inputs, "manifests": manifests, "runs": runs,
        "counts": {
            "projects": len(projects), "awaiting_review": sum(p["status"] == "review_pending" for p in projects),
            "prepared_inputs": sum(item["state"] == "prepared" for item in inputs),
            "unlinked_prepared_inputs": sum(item["state"] == "prepared" and not item["projects"] for item in inputs),
            "runs": len(runs),
        },
    }
