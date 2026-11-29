"""CLI and journal checks in disposable labs, with invented observations only."""
import hashlib
import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

from apps.cli.__main__ import main
from packages.research_core import camels_pilot, workflow
from packages.research_core.store import Conflict, LabError, Store
from packages.research_core.workbench import project_workbench
from tests.test_camels_worker import SAMPLE
from workers import camels_kr
from workers._camels_worker import analyze, read_observations


class CamelsPilotTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        self.store = Store(self.directory / "lab")
        self.raw = self.directory / "invented.csv"
        self.raw.write_bytes(SAMPLE)
        digest = hashlib.sha256(SAMPLE).hexdigest()
        self.enterContext(patch.object(camels_kr, "MEMBER_SHA256", digest))
        self.enterContext(patch.object(camels_kr, "MEMBER_BYTES", len(SAMPLE)))

        def computation(raw, score):
            if hashlib.sha256(raw).hexdigest() != digest:
                raise camels_kr.PilotError("Unexpected test digest")
            return {**analyze(read_observations(raw), score=score), "dataset_sha256": digest}

        self.enterContext(patch.object(camels_kr, "inspect_development",
                                       side_effect=lambda raw: computation(raw, False)))
        self.worker = self.enterContext(patch.object(camels_kr, "run_development",
                                                     side_effect=lambda raw: computation(raw, True)))

    def cli(self, *args, status=0):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = main(["--data-dir", str(self.store.directory), *args])
        self.assertEqual(code, status, err.getvalue())
        return json.loads(out.getvalue()) if out.getvalue() else err.getvalue()

    def project(self, **changes):
        fields = dict(title="Disposable pilot test", question="Test transition behavior?", domain="hydrology",
                      actor="software test", request_id="new")
        return self.store.create_project(**(fields | changes))

    def advance(self, doc, stage, content, outcome="not_evaluated"):
        operation = self.store, doc["id"], doc["revision"]
        reviewed = workflow.submit(*operation, stage, "software test", content)
        return workflow.decide(self.store, doc["id"], reviewed["revision"], f"gate-{stage}", "software test",
                               "accepted", "Disposable test journal with invented data", outcome)

    def ready(self, *, hypothesis_changes=None, data_changes=None, **project_changes):
        project = self.project(**project_changes)
        project = self.advance(project, "literature", self.cli("camels-plan", "literature"))
        proposal = self.cli("camels-plan", "hypothesis")
        project = self.advance(project, "hypothesis", proposal | (hypothesis_changes or {}))
        dataset = self.cli("camels-prepare", "--input", str(self.raw))["manifest"]
        return self.advance(project, "data", dataset | (data_changes or {}))

    def test_prepare_is_byte_exact_reusable_and_keeps_journal_empty(self):
        command = "camels-prepare", "--input", str(self.raw)
        prepared = self.cli(*command)
        path = Path(prepared["path"])
        self.assertEqual(path.read_bytes(), SAMPLE)
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(set(prepared["inventory"]), {"coverage", "dataset_sha256"})
        self.assertEqual(prepared, self.cli(*command))
        self.assertEqual(self.cli("list"), [])
        self.worker.assert_not_called()
        corrupted = b"X" * len(SAMPLE)
        self.raw.write_bytes(corrupted)
        self.assertIn("digest", self.cli(*command, status=1))
        self.assertEqual(path.read_bytes(), SAMPLE)
        self.raw.write_bytes(SAMPLE)
        path.write_bytes(corrupted)
        self.assertIn("differs", self.cli(*command, status=1))
        self.assertEqual(path.read_bytes(), corrupted)

    def test_early_attempt_never_reads_data_or_creates_decision(self):
        project = self.project()
        err = self.cli("camels-run", project["id"], "--revision", "1", "--actor", "test",
                       "--request-id", "early", status=1)
        self.assertIn("analysis stage", err)
        self.assertEqual(len(self.store.records(project["id"])), 1)
        self.worker.assert_not_called()

    def test_reject_other_domain(self):
        project = self.ready(domain="energy_data")
        with self.assertRaisesRegex(LabError, "hydrology"):
            workflow.camels_development(self.store, project["id"], project["revision"], "run", "test")
        self.worker.assert_not_called()

    def test_reject_method_change_after_approval(self):
        project = self.ready(hypothesis_changes={"method_version": "1+sha256.obsolete"})
        with self.assertRaisesRegex(LabError, "method_version"):
            workflow.camels_development(self.store, project["id"], project["revision"], "run", "test")
        self.worker.assert_not_called()

    def test_reject_different_gauge_in_approved_manifest(self):
        project = self.ready(data_changes={"identifier": "other gauge"})
        with self.assertRaisesRegex(LabError, "development gauge"):
            workflow.camels_development(self.store, project["id"], project["revision"], "run", "test")
        self.worker.assert_not_called()

    def test_failed_attempt_replay_then_new_run_and_review(self):
        project = self.ready()
        pid = project["id"]
        revision = project["revision"]
        path = camels_pilot.snapshot_path(self.store.directory)
        path.unlink()
        first = ("camels-run", pid, "--revision", str(revision), "--actor", "test", "--request-id", "r1")
        failed = self.cli(*first, status=1)
        self.assertEqual(failed["status"], "changes_requested")
        self.assertEqual(self.cli(*first, status=1), failed)
        self.worker.assert_not_called()
        self.cli("camels-prepare", "--input", str(self.raw))
        second = ("camels-run", pid, "--revision", str(failed["revision"]), "--actor", "test", "--request-id", "r2")
        result = self.cli(*second)
        self.assertEqual(result["status"], "review_pending")
        self.assertEqual(self.cli(*second), result)
        self.assertEqual(self.worker.call_count, 1)
        with self.assertRaises(Conflict):
            workflow.camels_development(self.store, pid, revision, "r3", "test")

        records = self.store.records(pid)
        previous, run = [r for r in records if r["kind"] == "run"]
        body = run["payload"]
        self.assertEqual(body["supersedes"]["id"], previous["id"])
        self.assertEqual([ref["id"] for ref in body["depends_on"]],
                         [r["id"] for r in records if r["kind"] == "artifact"][1:])
        self.assertEqual(body["result"]["method"], camels_kr.method_identity())
        self.assertEqual(body["result"]["independent_evaluation"], "not_performed")
        self.assertEqual(body["result"]["metrics"], {"monthly_median_mae": 8 / 3, "pooled_median_mae": 5 / 3})
        before_g4 = project_workbench(self.store, pid)
        self.assertEqual(before_g4["evidence"]["level"], "L1")
        self.assertFalse(before_g4["evidence"]["synthetic"])

        approved = workflow.decide(self.store, pid, result["revision"], "g4", "test", "accepted", "test only")
        after_g4 = project_workbench(self.store, pid)
        self.assertEqual(after_g4["evidence"]["level"], "L2")
        self.assertIn("L2", after_g4["evidence"]["label_en"])
        validation = self.advance(approved, "validation", {
            "checks": "Invented days only", "independence": "None", "limitations": "Disposable test"},
            outcome="contradictory")
        self.assertEqual(self.store.records(pid)[-1]["payload"]["outcome_scope"], "exploratory_development")
        manuscript = self.advance(validation, "manuscript", {
            "draft": "Test draft", "claim": "Test claim", "basis_stage": "analysis",
            "limitations": "Disposable test", "ai_disclosure": "Software test only"})
        finished = self.advance(manuscript, "review", {
            "findings": "Test", "independence": "None", "conflicts": "Test", "limitations": "Test"})
        with self.assertRaisesRegex(LabError, "only synthetic"):
            workflow.approve_export(self.store, pid, finished["revision"], "export", "test", "test", True)
