"""CLI and journal checks in disposable labs, with invented observations only."""
import hashlib
import io
import json
import tempfile
from copy import deepcopy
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


class PilotCase(unittest.TestCase):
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



class CamelsPilotTests(PilotCase):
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
        self.assertEqual(project_workbench(self.store, pid)["export"]["kind"], "empirical_local_bundle")
        approved = workflow.approve_export(self.store, pid, finished["revision"], "export", "test", "test", True)
        bundle = workflow.export_bundle(self.store, pid, approved["revision"])
        self.assertEqual(bundle["contents"]["outcome"], "contradictory")
        self.assertEqual(bundle["contents"]["outcome_scope"], "exploratory_development")


class EmpiricalVerificationTests(PilotCase):
    """Reproduction, L3 and empirical local export on a disposable development study."""

    def reviewed_run(self, runs=1):
        project = self.ready()
        for attempt in range(runs):
            project = workflow.camels_development(self.store, project["id"], project["revision"], f"run{attempt}", "test")
        return workflow.decide(self.store, project["id"], project["revision"], "g4", "test", "accepted", "test only")

    def run_record(self, project):
        return workflow.accepted_inputs(self.store.records(project["id"]))["analysis"]

    def reproduction(self, project, **changes):
        run = self.run_record(project)
        report = {"reproducer": "Second investigator", "analysis_record_id": run["id"],
                  "method_sha256": run["payload"]["result"]["method"]["sha256"], "dataset_sha256": "c" * 64,
                  "independent_data": True, "outcome": "reproduced",
                  "metrics": {"monthly_median_mae": 2.5, "pooled_median_mae": 1.5}, "notes": "Invented report."}
        return workflow.record_reproduction(self.store, project["id"], project["revision"],
                                            f"repro-{project['revision']}", "test", report | changes)

    def finish(self, project, outcome="null", claims=None):
        project = self.advance(project, "validation", {
            "checks": "Invented days only", "independence": "None", "limitations": "Validation limits"},
            outcome=outcome)
        manuscript = {"draft": "Test draft", "claim": "Test claim", "basis_stage": "analysis",
                      "limitations": "Manuscript limits", "ai_disclosure": "Software test only"}
        if claims is not None:
            manuscript["claims"] = claims(project)
        project = self.advance(project, "manuscript", manuscript)
        return self.advance(project, "review", {
            "findings": "Test", "independence": "None", "conflicts": "Test", "limitations": "Review limits"})

    def export(self, project):
        project = workflow.approve_export(self.store, project["id"], project["revision"],
                                          f"approve-{project['revision']}", "test", "Rights checked", True)
        return project, workflow.export_bundle(self.store, project["id"], project["revision"])

    def test_reproduction_raises_level_only_for_independent_reproduced_empirical_run(self):
        project = self.reviewed_run()
        pid = project["id"]
        self.assertEqual(project_workbench(self.store, pid)["evidence"]["code"], "L2_development")
        for change in ({"independent_data": False}, {"outcome": "partially_reproduced"}, {"outcome": "failed"}):
            project = self.reproduction(project, **change)
            self.assertEqual(project_workbench(self.store, pid)["evidence"]["level"], "L2", change)
        project = self.reproduction(project, outcome="contradictory")
        project = self.reproduction(project)
        wb = project_workbench(self.store, pid)
        self.assertEqual(wb["evidence"]["code"], "L3_reproduced")
        self.assertEqual(wb["evidence"]["level"], "L3")
        self.assertTrue(wb["evidence"]["label_en"].startswith("Independently reproduced (L3)"))
        self.assertIn("Conflicting", wb["evidence"]["label_en"])
        self.assertEqual(wb["evidence"]["conflicting_reproductions"], 2)
        self.assertEqual([r["outcome"] for r in wb["reproductions"]],
                         ["reproduced", "contradictory", "failed", "partially_reproduced", "reproduced"])
        self.assertTrue(all(r["current_lineage"] for r in wb["reproductions"]))
        edges = {(e["from"], e["to"], e["relation"]) for e in wb["graph"]["edges"]}
        run_id = self.run_record(project)["id"]
        self.assertIn((wb["reproductions"][1]["id"], run_id, "contradicts"), edges)
        self.assertIn((wb["reproductions"][0]["id"], run_id, "reproduces"), edges)

        # Reopening the analysis invalidates the lineage: the old reports stay readable but no longer count.
        project = workflow.revise(self.store, pid, project["revision"], "reopen", "test", "analysis", "Rerun")
        wb = project_workbench(self.store, pid)
        self.assertEqual(wb["evidence"]["level"], "L1")
        self.assertFalse(any(r["current_lineage"] for r in wb["reproductions"]))

    def test_negative_empirical_study_exports_verifies_and_rejects_tampering(self):
        project = self.finish(self.reviewed_run(), outcome="contradictory")
        pid = project["id"]
        wb = project_workbench(self.store, pid)
        self.assertEqual(wb["export"], {"eligible": True, "kind": "empirical_local_bundle",
                                        "scope": "local_export_only", "approved": False, "can_approve": True,
                                        "can_export": False, "reason": None})
        self.assertEqual(self.cli("list")[0]["id"], pid)
        with self.assertRaisesRegex(LabError, "approval"):
            workflow.export_bundle(self.store, pid, project["revision"])
        project, bundle = self.export(project)
        contents = bundle["contents"]
        self.assertEqual(contents["kind"], "empirical_local_bundle")
        self.assertEqual(contents["scope"], "local_export_only")
        self.assertEqual(contents["evidence_class"], "development_estimate")
        self.assertEqual(contents["evidence_level"]["code"], "L2_development")
        self.assertEqual((contents["outcome"], contents["outcome_scope"]), ("contradictory", "exploratory_development"))
        self.assertEqual((contents["external_review"], contents["publication"]), ("not_obtained", "not_published"))
        self.assertEqual(contents["limitations"][:3], ["Validation limits", "Manuscript limits", "Review limits"])
        self.assertIn("Not externally reviewed", contents["limitations"][-1])
        self.assertEqual(contents["claims"][0]["source"], "legacy_claim")
        self.assertEqual(bundle["approval"]["payload"]["bundle_kind"], "empirical_local_bundle")
        self.assertNotIn("project_created", json.dumps(contents))

        roundtrip = json.loads(json.dumps(bundle))
        report = workflow.verify_bundle(roundtrip)
        self.assertEqual((report["verified"], report["re_executed"], report["evidence_level"], report["outcome"]),
                         (True, False, "L2", "contradictory"))
        self.assertIn("source bytes", report["re_execution_note"])

        def resign(changed):
            approval = changed["approval"]
            approval["payload"]["bundle_sha256"] = workflow.json_digest(changed["contents"])
            approval["sha256"] = workflow.json_digest(approval["payload"])
            return changed

        inflated = deepcopy(roundtrip)
        inflated["contents"]["evidence_level"] = {**inflated["contents"]["evidence_level"], "level": "L3"}
        with self.assertRaisesRegex(LabError, "evidence level"):
            workflow.verify_bundle(resign(inflated))
        positive = deepcopy(roundtrip)
        positive["contents"]["outcome"] = "supportive"
        with self.assertRaisesRegex(LabError, "validation outcome"):
            workflow.verify_bundle(resign(positive))
        unsigned = deepcopy(roundtrip)
        unsigned["contents"]["stages"]["analysis"]["artifact"]["payload"]["result"]["metrics"]["pooled_median_mae"] = 0
        with self.assertRaisesRegex(LabError, "digest"):
            workflow.verify_bundle(unsigned)
        published = deepcopy(roundtrip)
        published["contents"]["publication"] = "published"
        with self.assertRaisesRegex(LabError, "scope"):
            workflow.verify_bundle(resign(published))
        dropped = deepcopy(roundtrip)
        dropped["contents"]["limitations"] = dropped["contents"]["limitations"][:-1]
        with self.assertRaisesRegex(LabError, "limitations"):
            workflow.verify_bundle(resign(dropped))
        broken = deepcopy(roundtrip)
        del broken["contents"]["stages"]["review"]
        with self.assertRaisesRegex(LabError, "empirical"):
            workflow.verify_bundle(resign(broken))

        # A later reproduction lapses the approval; the stale revision cannot export.
        approved_revision = project["revision"]
        project = self.reproduction(project)
        self.assertEqual(project["status"], "draft")
        with self.assertRaises(Conflict):
            workflow.export_bundle(self.store, pid, approved_revision)
        project, bundle = self.export(project)
        self.assertEqual(bundle["contents"]["evidence_level"]["code"], "L3_reproduced")
        self.assertEqual(len(bundle["contents"]["reproductions"]), 1)
        self.assertEqual(workflow.verify_bundle(json.loads(json.dumps(bundle)))["evidence_level"], "L3")

    def test_multi_claim_empirical_bundle_includes_cited_history(self):
        project = self.reviewed_run(runs=2)
        pid = project["id"]
        project = self.reproduction(project, outcome="failed", independent_data=False)
        repro_id = self.store.records(pid)[-1]["id"]
        # The first, superseded development run is a historical record outside the seven stages.
        first_run = next(r["id"] for r in self.store.records(pid) if r["kind"] == "run")

        def claims(_project):
            ids = {s: r["id"] for s, r in workflow.accepted_inputs(self.store.records(pid)).items()}
            return [
                {"id": "seasonal", "text": "Monthly medians did not beat the pooled median.",
                 "claim_type": "predictive", "evidence_ids": [ids["analysis"], ids["validation"]],
                 "counter_evidence_ids": [repro_id], "status": "qualified", "limitations": "One gauge."},
                {"id": "repeat", "text": "An earlier identical run gave the same errors.",
                 "claim_type": "methodological", "evidence_ids": [first_run, ids["literature"]],
                 "counter_evidence_ids": [], "status": "supported", "limitations": "Same code and data."},
            ]

        project = self.finish(project, outcome="null", claims=claims)
        project, bundle = self.export(project)
        contents = bundle["contents"]
        self.assertEqual([c["id"] for c in contents["claims"]], ["seasonal", "repeat"])
        self.assertEqual([r["id"] for r in contents["evidence_records"]], [first_run])
        self.assertEqual(contents["outcome"], "null")
        self.assertEqual(contents["reproductions"][0]["payload"]["outcome"], "failed")
        report = workflow.verify_bundle(json.loads(json.dumps(bundle)))
        self.assertEqual((report["claims"], report["reproductions"]), (2, 1))

        smuggled = json.loads(json.dumps(bundle))
        smuggled["contents"]["evidence_records"] = []
        smuggled["approval"]["payload"]["bundle_sha256"] = workflow.json_digest(smuggled["contents"])
        smuggled["approval"]["sha256"] = workflow.json_digest(smuggled["approval"]["payload"])
        with self.assertRaisesRegex(LabError, "outside the bundle"):
            workflow.verify_bundle(smuggled)
