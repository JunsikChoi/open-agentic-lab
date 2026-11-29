"""Read-model checks against disposable journals and invented input bytes."""
import hashlib
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from apps.api.server import LabHandler
from tests.test_dashboard import WireRequest
from packages.discovery import accept, candidates, triage
from packages.providers import suggest
from packages.providers import local
from packages.research_core import camels_pilot, workflow, workspace
from packages.research_core.store import Store
from workers import camels_kr


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        temporary = self.enterContext(tempfile.TemporaryDirectory())
        self.store = Store(Path(temporary))
        raw = b"invented local inventory test only\n"
        self.enterContext(patch.object(camels_kr, "MEMBER_SHA256", hashlib.sha256(raw).hexdigest()))
        self.enterContext(patch.object(camels_kr, "MEMBER_BYTES", len(raw)))
        self.inspect = self.enterContext(patch.object(camels_kr, "inspect_development", return_value={
            "coverage": {"training": {"observed_days": 3, "expected_days": 1461},
                         "development_test": {"observed_days": 2, "expected_days": 366}}}))
        scorer = self.enterContext(patch.object(camels_kr, "run_development", side_effect=AssertionError))
        self.addCleanup(scorer.assert_not_called)
        workspace._known_camels_coverage.cache_clear()
        self.addCleanup(workspace._known_camels_coverage.cache_clear)
        self.path = camels_pilot.snapshot_path(self.store.directory)
        self.path.write_bytes(raw)
        self.candidate = candidates(domain="hydrology")[0]

    def snapshot(self):
        return workspace.workspace_snapshot(self.store)

    def input(self):
        return self.snapshot()["inputs"][0]

    def project(self, key, domain="hydrology"):
        return self.store.create_project(title=self.candidate["title"], domain=domain,
                                         question=self.candidate["question"], actor="test", request_id=key)

    def accepted(self):
        return accept(self.store, self.candidate["id"], "test", "fixture", "accept",
                      expected_sha256=self.candidate["sha256"],
                      checks=dict.fromkeys(("source", "novelty", "data_rights", "validation"), "test fixture"))

    def submit(self, p, contents):
        return workflow.submit(self.store, p["id"], p["revision"], f'{p["id"]}-{p["revision"]}-submit',
                               "test", contents)

    def approve(self, p):
        return workflow.decide(self.store, p["id"], p["revision"], f'{p["id"]}-{p["revision"]}-decide',
                               "test", "accepted", "Controlled software test")

    def to_data(self, p):
        for contents in (camels_pilot.literature(), camels_pilot.hypothesis()):
            p = self.approve(self.submit(p, contents))
        return p

    def test_prepared_snapshot_reads_once_concurrently_and_never_creates_a_project(self):
        before = self.store.db_path.read_bytes()
        with ThreadPoolExecutor(max_workers=4) as pool:
            snapshots = list(pool.map(lambda _: self.snapshot(), range(4)))
        snapshot = snapshots[0]
        self.assertTrue(all(s == snapshot for s in snapshots))
        self.assertEqual(snapshot["counts"], {"projects": 0, "runs": 0, "prepared_inputs": 1,
                                              "unlinked_prepared_inputs": 1, "awaiting_review": 0})
        item = snapshot["inputs"][0]
        self.assertEqual(item["next_action"], "review_candidate")
        self.assertEqual([(p["role"], p["observed_days"], p["expected_days"]) for p in item["periods"]],
                         [("training", 3, 1461), ("development_test", 2, 366), ("reserved", None, None)])
        self.inspect.assert_called_once()
        self.assertEqual(self.store.db_path.read_bytes(), before)

    def test_changed_missing_nonregular_and_worker_error_block_prepared_label(self):
        original = self.path.read_bytes()
        self.assertEqual(self.input()["state"], "prepared")
        self.path.write_bytes(original[::-1])
        self.assertEqual(self.input()["state"], "invalid")
        self.assertTrue(all(p["observed_days"] is None for p in self.input()["periods"]))
        self.path.unlink()
        self.assertEqual(self.input()["state"], "missing")
        self.path.symlink_to(self.store.db_path)
        self.assertEqual(self.input()["state"], "invalid")
        self.path.unlink()
        self.path.write_bytes(original)
        workspace._known_camels_coverage.cache_clear()
        self.inspect.side_effect = camels_kr.PilotError("test-only worker failure")
        self.assertEqual(self.input()["state"], "unavailable")
        self.inspect.side_effect = None
        self.assertEqual(self.input()["state"], "prepared")
        with patch.object(camels_pilot, "read_member", side_effect=PermissionError):
            self.assertEqual(self.input()["state"], "unavailable")

    def test_recorded_triage_and_manifest_match_scope_links_to_the_actual_studies(self):
        unrelated = self.project("unrelated")
        self.project("same-title-but-energy", domain="energy_data")
        self.assertEqual(self.input()["projects"], [])
        accepted = self.accepted()
        self.assertEqual(self.input()["projects"], [{"id": accepted["id"], "title": accepted["title"], "basis": "candidate"}])
        exact = camels_pilot.manifest("2026-11-28")
        p = self.submit(self.to_data(accepted), exact)
        self.assertEqual(self.input()["projects"], [{"id": p["id"], "title": p["title"], "basis": "candidate_and_manifest"}])
        self.assertEqual(self.snapshot()["counts"]["awaiting_review"], 1)
        self.submit(p, exact | {"identifier": "a different gauge"})
        self.assertEqual(self.input()["projects"], [])
        manually_linked = self.submit(self.to_data(unrelated), exact)
        self.assertEqual(self.input()["projects"], [{"id": manually_linked["id"], "title": manually_linked["title"], "basis": "manifest"}])
        workflow.revise(self.store, manually_linked["id"], manually_linked["revision"],
                        "retire-manifest", "test", "literature", "New test question")
        self.assertEqual(self.input()["projects"], [])
        self.assertEqual(self.snapshot()["counts"]["unlinked_prepared_inputs"], 1)

    def test_manifests_include_any_domain_and_only_current_data_with_exact_review_standing(self):
        p = self.project("electricity", domain="energy_data")
        p = self.to_data(p)
        # A source reference in a project document does not imply that its bytes have been inspected.
        contents = camels_pilot.manifest("2026-11-28") | {
            "identifier": "building-meter-42", "units": "kWh", "source": "https://example.org/energy",
            "sha256": "8" * 64, "provider": "software test", "version": "test-v1"}
        p = self.submit(p, contents)
        result = self.snapshot()
        manifest, = result["manifests"]
        self.assertEqual(manifest, {"project_id": p["id"], "project_title": p["title"],
                                    "record_id": self.store.records(p["id"])[-1]["id"],
                                    "identifier": "building-meter-42", "units": "kWh", "kind": "public",
                                    "accepted": False, "revision": p["revision"]})
        self.assertEqual(result["inputs"][0]["projects"], [])
        p = self.approve(p)
        self.assertTrue(self.snapshot()["manifests"][0]["accepted"])
        workflow.revise(self.store, p["id"], p["revision"], "rework-energy", "test", "data", "Test revision")
        self.assertEqual(self.snapshot()["manifests"], [])

    def test_deferred_and_declined_are_separate_from_registration(self):
        for rev, decision in enumerate(("deferred", "declined")):
            triage(self.store, self.candidate["id"], "test", "test fixture", f"triage-{rev}",
                   decision=decision, expected_sha256=self.candidate["sha256"], expected_triage_revision=rev)
            item = self.input()
            self.assertEqual((item["next_action"], item["projects"]), (f"reconsider_{decision}", []))

    def test_invocations_include_unfinished_reservations_with_one_row_per_attempt(self):
        p = self.approve(self.submit(self.project("one"), camels_pilot.literature()))
        p = suggest(self.store, p["id"], p["revision"], "mock", "test", "methodologist")
        with patch.object(local, "exchange", side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
            suggest(self.store, p["id"], p["revision"], "interrupted", "test", "methodologist",
                    local_model="software-test")
        runs = self.snapshot()["runs"]
        self.assertEqual([r["status"] for r in runs], ["reserved", "succeeded"])
        self.assertTrue(all(r["kind"] == "agent" and r["role"] == "methodologist" for r in runs))
        reservation = runs[0]["record_id"]
        now = self.store.project(p["id"])
        workflow.revise(self.store, p["id"], now["revision"], "reopen", "test", "hypothesis", "Test revision")
        self.store.finish_provider_run(p["id"], reservation, {
            "status": "succeeded", "output": {"suggestion": "Discarded test suggestion"}, "error_code": None,
            "finished_at": "2026-11-28T00:00:00+00:00", "duration_ms": 0, "input_tokens": 1, "output_tokens": 1, "system_fingerprint": None,
        })
        q = self.project("two")
        for stage in ("literature", "hypothesis", "data"):
            q = self.approve(self.submit(q, workflow.EXAMPLE_INPUTS[stage]))
        with patch.object(workflow, "run_fixture", side_effect=workflow.FixtureError("test failure")):
            workflow.fixture(self.store, q["id"], q["revision"], "failed-demo", "test")
        snapshot = self.snapshot()
        self.assertEqual(snapshot["counts"]["runs"], 3)
        failed, stale, mock = snapshot["runs"]
        self.assertEqual((failed["kind"], failed["status"], failed["role"]), ("analysis", "failed", ""))
        self.assertEqual((stale["status"], stale["model"]), ("stale", "software-test"))
        self.assertNotEqual(stale["record_id"], reservation)
        self.assertEqual(mock["status"], "succeeded")
        self.assertNotIn("output", stale)
        self.assertEqual(len({r["project_id"] for r in snapshot["runs"]}), 2)

    def test_source_attempt_count_uses_exact_historical_input_even_after_rework(self):
        p = self.to_data(self.project("manual"))
        p = self.approve(self.submit(p, camels_pilot.manifest("2026-11-28")))
        self.path.unlink()
        p = workflow.camels_development(self.store, p["id"], p["revision"], "failed-without-reading", "test")
        self.assertEqual(self.input()["analysis_run_count"], 1)
        p = workflow.revise(self.store, p["id"], p["revision"], "reopen", "test", "literature", "Rework test")
        item = self.input()
        self.assertEqual((item["analysis_run_count"], item["projects"]), (1, []))

    def test_unresolvable_analysis_and_legacy_agent_records_do_not_manufacture_counts(self):
        p = self.project("legacy")
        def append(_project, _records):
            return {}, [{"kind": "run", "payload": {"stage": "analysis", "status": "failed"}},
                        {"kind": "provider_run", "payload": {"status": "failed", "role": "reviewer"}}]
        self.store.mutate(p["id"], p["revision"], "legacy-shapes", "test", {}, append)
        result = self.snapshot()
        self.assertEqual(result["counts"]["runs"], 2)
        self.assertIsNone(result["inputs"][0]["analysis_run_count"])
        self.assertTrue(all(run["evidence_class"] is None for run in result["runs"]))

    def test_launch_action_requires_matching_method_domain_data_terms_and_verified_bytes(self):
        p = self.to_data(self.project("grant"))
        exact = camels_pilot.manifest("2026-11-28")
        p = self.approve(self.submit(p, exact))
        def action():
            return self.snapshot()["projects"][0]["next_action"]
        self.assertEqual(action(), "run")
        self.path.unlink()
        self.assertEqual(action(), "prepare_input")
        self.path.write_bytes(b"changed")
        self.assertEqual(action(), "check_input")
        p = workflow.revise(self.store, p["id"], p["revision"], "replace", "test", "data", "Different terms")
        self.approve(self.submit(p, exact | {"license": "different terms"}))
        self.assertEqual(action(), "review_method")
        self.assertEqual(workspace._analysis_action({"domain": "energy_data"}, {}, self.fail), "review_method")

    def test_analysis_detail_uses_the_home_action_and_only_inspects_its_source(self):
        def detail(project_id):
            path = f"/api/v1/projects/{project_id}/workbench"
            wire = WireRequest(f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:8766\r\n\r\n")
            LabHandler(wire, ("127.0.0.1", 1000), SimpleNamespace(server_port=8766), store=self.store)
            headers, body = wire.output.getvalue().decode().split("\r\n\r\n", 1)
            self.assertIn("200 OK", headers)
            return json.loads(body)

        def check(p, next_action):
            summary = next(item for item in self.snapshot()["projects"] if item["id"] == p["id"])
            self.assertEqual(summary["next_action"], next_action)
            # The per-project workbench route reuses the project read instead of loading every study.
            with patch("apps.api.server.workspace_snapshot", side_effect=AssertionError):
                wb = detail(p["id"])
            self.assertEqual(wb["analysis"]["action"], next_action)
            camels_method = next(m for m in wb["analysis"]["methods"] if m["id"] == "camels-run")
            self.assertEqual(camels_method["eligible"], next_action == "run")

        p = self.project("details")
        with patch.object(workspace, "_camels_coverage", side_effect=AssertionError):
            wb0 = detail(p["id"])
            self.assertIsNone(wb0["analysis"]["action"])
        exact = camels_pilot.manifest("2026-11-28")
        p = self.approve(self.submit(self.to_data(p), exact))
        check(p, "run")
        incomplete = [r for r in self.store.records(p["id"])
                      if not (r["kind"] == "gate_decision" and r["payload"]["from_stage"] == "data")]
        self.assertEqual(workspace.analysis_stage_action(self.store.directory, p, incomplete), "review_method")
        original = self.path.read_bytes()
        self.path.unlink()
        check(p, "prepare_input")
        self.path.write_bytes(original[::-1])
        check(p, "check_input")
        self.path.write_bytes(original)
        p = workflow.revise(self.store, p["id"], p["revision"], "change-rights", "test", "data", "Test terms")
        p = self.approve(self.submit(p, exact | {"license": "unverified permission"}))
        check(p, "review_method")
        other = self.to_data(self.project("wrong-domain", domain="energy_data"))
        other = self.approve(self.submit(other, exact))
        check(other, "review_method")

    def test_release_actions_reflect_implemented_export_scope(self):
        project = {"stage": "ready", "status": "draft"}
        for evidence, action in (("demo", "review_export"), ("development_estimate", "review_export"),
                                 (None, "review_release_policy")):
            self.assertEqual(workspace._project_action(project, {"analysis": {"payload": {"evidence_class": evidence}}}, self.fail),
                             action)

    def test_second_registered_input_keeps_its_own_projects(self):
        def describe(_directory):
            return {"id": "example-input", "candidate_id": "building-energy", "domain": "energy_data",
                    "state": "prepared"}

        adapter = workspace.InputAdapter(describe, lambda data: data.get("identifier") == "example")
        with patch.object(workspace, "INPUT_ADAPTERS", (*workspace.INPUT_ADAPTERS, adapter)):
            self.accepted()
            first, second = self.snapshot()["inputs"]
            self.assertEqual(first["next_action"], "view_project")
            self.assertEqual(second["next_action"], "review_candidate")
