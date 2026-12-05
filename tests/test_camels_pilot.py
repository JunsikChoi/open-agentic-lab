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
from packages.research_core import camels_pilot, evidence, workflow
from packages.research_core.store import Conflict, LabError, Store
from packages.research_core.workbench import project_workbench
from tests.test_camels_worker import RESERVED, SAMPLE
from workers import camels_kr
from workers._camels_worker import RESERVED_YEARS, analyze, evaluate_frozen, read_observations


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
        reviewed = workflow.submit(*operation, f"{stage}-{doc['id']}", "software test", content)
        return workflow.decide(self.store, doc["id"], reviewed["revision"], f"gate-{stage}-{doc['id']}", "software test",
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


class StudyCase(PilotCase):
    def reviewed_run(self, runs=1, **project_changes):
        project = self.ready(**project_changes)
        pid = project["id"]
        for attempt in range(runs):
            project = workflow.camels_development(self.store, pid, project["revision"], f"run{attempt}-{pid}", "test")
        return workflow.decide(self.store, pid, project["revision"], f"g4-{pid}", "test", "accepted", "test only")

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



class EmpiricalVerificationTests(StudyCase):
    """Reproduction, L3 and empirical local export on a disposable development study."""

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
        self.assertIn((run_id, wb["reproductions"][1]["id"], "contradicts"), edges)
        self.assertIn((run_id, wb["reproductions"][0]["id"], "reproduces"), edges)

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

        # Regression: a crafted reproduction claiming independent_data with the original dataset SHA-256 must fail.
        same_ds = json.loads(json.dumps(bundle))
        repro = same_ds["contents"]["reproductions"][0]
        repro["payload"]["dataset_sha256"] = same_ds["contents"]["stages"]["analysis"]["artifact"]["payload"]["result"]["dataset_sha256"]
        repro["sha256"] = workflow.json_digest(repro["payload"])
        with self.assertRaisesRegex(LabError, "original dataset SHA-256"):
            workflow.verify_bundle(resign(same_ds))

        # Regression: smuggling a reproduction_report inside evidence_records must fail verification.
        smuggled_repro = json.loads(json.dumps(bundle))
        moved = smuggled_repro["contents"]["reproductions"].pop()
        smuggled_repro["contents"]["evidence_records"].append(moved)
        with self.assertRaisesRegex(LabError, "evidence_records record kind"):
            workflow.verify_bundle(resign(smuggled_repro))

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


class ReservedEvaluationTests(StudyCase):
    """Separately confirmed, single-use evaluation of frozen predictors on the reserved gauge."""

    def setUp(self):
        super().setUp()
        self.reserved = self.directory / "reserved.csv"
        self.reserved.write_bytes(RESERVED)
        self.reserved_sha = hashlib.sha256(RESERVED).hexdigest()

        def isolated(raw, frozen):
            with patch("workers._camels_worker.statistics.median", side_effect=AssertionError("refit")):
                report = evaluate_frozen(read_observations(raw, tuple(RESERVED_YEARS)), frozen["monthly"],
                                         frozen["pooled"])
            report = json.loads(json.dumps({**report, "dataset_sha256": hashlib.sha256(raw).hexdigest()}))
            camels_kr._validate_report(report, "reserved_eval", {**frozen, "sha256": report["dataset_sha256"]})
            return report

        self.isolated = isolated
        self.evaluator = self.enterContext(patch.object(camels_kr, "evaluate_reserved", side_effect=isolated))
        self.reader = self.enterContext(patch.object(camels_pilot, "read_reserved", wraps=camels_pilot.read_reserved))

    def prepare_reserved(self):
        return self.cli("camels-prepare-reserved", "--input", str(self.reserved), "--sha256", self.reserved_sha)

    def evaluate(self, project, request_id="reserved", **options):
        return workflow.camels_evaluate_reserved(self.store, project["id"], project["revision"], request_id, "test",
                                                 confirm_reserved_once=options.pop("confirm", True), **options)

    def test_prepare_reserved_is_separate_header_only_and_refuses_development_bytes(self):
        prepared = self.prepare_reserved()
        path = Path(prepared["path"])
        self.assertEqual(path, camels_pilot.reserved_path(self.store.directory, self.reserved_sha))
        self.assertNotEqual(path, camels_pilot.snapshot_path(self.store.directory))
        self.assertEqual(path.read_bytes(), RESERVED)
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual((prepared["inspection"], prepared["identity_check"], prepared["gauge"]),
                         ("header_only", "expected_sha256_matched", "2001655"))
        self.assertEqual(self.prepare_reserved(), prepared)
        self.assertEqual(camels_pilot.prepared_reserved(self.store.directory), [self.reserved_sha])
        self.evaluator.assert_not_called()
        self.worker.assert_not_called()
        self.assertEqual(self.cli("list"), [])
        unpinned = self.cli("camels-prepare-reserved", "--input", str(self.reserved))
        self.assertEqual(unpinned["identity_check"], "content_address_only")
        for content, message in ((SAMPLE, "development gauge"), (b"date,flow\n2021-01-01,1\n", "header")):
            self.reserved.write_bytes(content)
            self.assertIn(message, self.cli("camels-prepare-reserved", "--input", str(self.reserved), status=1))
        self.reserved.write_bytes(RESERVED)
        self.assertIn("differs", self.cli("camels-prepare-reserved", "--input", str(self.reserved),
                                          "--sha256", "0" * 64, status=1))
        self.assertEqual(camels_pilot.prepared_reserved(self.store.directory), [self.reserved_sha])

    def test_development_and_overview_never_open_the_reserved_gauge(self):
        from packages.research_core.workspace import workspace_snapshot
        self.prepare_reserved()
        self.reader.reset_mock()
        project = self.ready()
        workspace_snapshot(self.store)
        project = workflow.camels_development(self.store, project["id"], project["revision"], "run", "test")
        project_workbench(self.store, project["id"])
        workflow.decide(self.store, project["id"], project["revision"], "g4", "test", "accepted", "test only")
        project_workbench(self.store, project["id"])
        workspace_snapshot(self.store)
        self.cli("camels-prepare", "--input", str(self.raw))
        self.reader.assert_not_called()
        self.evaluator.assert_not_called()

    def test_gates_confirmation_and_preparation_fail_closed_without_reading(self):
        project = self.ready()
        with self.assertRaisesRegex(LabError, "confirm"):
            self.evaluate(project, confirm=False)
        with self.assertRaisesRegex(LabError, "confirm"):
            self.evaluate(project, confirm="yes")
        self.prepare_reserved()
        self.reader.reset_mock()
        with self.assertRaisesRegex(LabError, "accepted G4"):
            self.evaluate(project)
        project = workflow.camels_development(self.store, project["id"], project["revision"], "run", "test")
        with self.assertRaisesRegex(LabError, "accepted G4"):
            self.evaluate(project)
        self.assertIn("accepted G4", project_workbench(self.store, project["id"])["reserved_evaluation_action"]["reason"])
        project = workflow.decide(self.store, project["id"], project["revision"], "g4", "test", "accepted", "ok")
        camels_pilot.reserved_path(self.store.directory, self.reserved_sha).unlink()
        with self.assertRaisesRegex(LabError, "camels-prepare-reserved"):
            self.evaluate(project)
        with self.assertRaisesRegex(LabError, "lowercase"):
            self.evaluate(project, reserved_sha256="XYZ")
        self.assertFalse(any(r["kind"] == "reserved_evaluation" for r in self.store.records(project["id"])))
        self.reader.assert_not_called()
        self.evaluator.assert_not_called()

    def test_single_use_evaluation_of_frozen_predictors(self):
        self.prepare_reserved()
        project = self.reviewed_run()
        pid = project["id"]
        before = self.store.records(pid)
        run = self.run_record(project)
        self.assertTrue(project_workbench(self.store, pid)["reserved_evaluation_action"]["eligible"])
        result = self.cli("camels-eval-reserved", pid, "--revision", str(project["revision"]), "--actor", "test",
                          "--request-id", "reserved", "--confirm-reserved-once")
        self.assertEqual(result["evaluation"]["status"], "succeeded")
        self.assertEqual(self.cli("camels-eval-reserved", pid, "--revision", str(project["revision"]), "--actor",
                                  "test", "--request-id", "reserved", "--confirm-reserved-once"), result)
        self.assertEqual(self.evaluator.call_count, 1)
        records = self.store.records(pid)
        self.assertEqual(records[:len(before)], before)  # the G4 development run is untouched
        record = records[-1]
        body = record["payload"]
        self.assertEqual((record["kind"], body["evidence_class"], body["status"]),
                         ("reserved_evaluation", "independent_evaluation", "succeeded"))
        self.assertEqual(body["development_run"], {"id": run["id"], "sha256": run["sha256"]})
        frozen = self.evaluator.call_args.args[1]
        self.assertEqual(frozen, {"monthly": run["payload"]["result"]["training_monthly_medians"],
                                  "pooled": run["payload"]["result"]["training_pooled_median"]})
        self.assertEqual(body["result"]["metrics"], {"monthly_median_mae": 4 / 3, "pooled_median_mae": 3.0})
        self.assertEqual((body["result"]["retraining"], body["result"]["reserved_dataset"]["sha256"]),
                         ("none", self.reserved_sha))
        self.assertEqual(body["lab_prior_uses"], [])

        wb = project_workbench(self.store, pid)
        evaluation, = wb["reserved_evaluations"]
        self.assertTrue(evaluation["current_lineage"])
        self.assertEqual(wb["evidence"]["level"], "L2")
        self.assertIn("Reserved-basin evaluation recorded", wb["evidence"]["label_en"])
        self.assertFalse(wb["reserved_evaluation_action"]["eligible"])
        self.assertIn("already evaluated", wb["reserved_evaluation_action"]["reason"])
        edges = {(e["from"], e["to"], e["relation"]) for e in wb["graph"]["edges"]}
        self.assertIn((run["id"], record["id"], "evaluated_by"), edges)

        project = self.store.project(pid)
        with self.assertRaisesRegex(LabError, "already evaluated"):
            self.evaluate(project, request_id="again")
        # Revising the protocol and rerunning does not reopen the spent holdout in this project.
        project = workflow.revise(self.store, pid, project["revision"], "rerun", "test", "analysis", "Rerun")
        project = workflow.camels_development(self.store, pid, project["revision"], "run-2", "test")
        project = workflow.decide(self.store, pid, project["revision"], "g4-2", "test", "accepted", "ok")
        with self.assertRaisesRegex(LabError, "already evaluated"):
            self.evaluate(project, request_id="after-revision")
        self.assertFalse(project_workbench(self.store, pid)["reserved_evaluations"][0]["current_lineage"])
        self.assertEqual(self.evaluator.call_count, 1)

        # Another project in this lab may evaluate, but the earlier use is disclosed.
        other = self.reviewed_run(request_id="second-project")
        self.evaluate(other, request_id="other")
        self.assertEqual(self.store.records(other["id"])[-1]["payload"]["lab_prior_uses"],
                         [{"project_id": pid, "record_id": record["id"]}])

    def test_canonical_classifier_accepts_the_real_empirical_journal(self):
        self.prepare_reserved()
        project = self.reviewed_run(runs=2)
        pid = project["id"]
        project = self.evaluate(project)
        records = self.store.records(pid)
        active, accepted = workflow.current_artifacts(records), workflow.accepted_inputs(records)
        runs = [r for r in records if r["kind"] == "run"]
        evaluation = records[-1]
        self.assertEqual(len(runs), 2)
        self.assertFalse(evidence.is_synthetic_lineage(active, records))
        for record in (*runs, evaluation):  # a repeat on identical pinned inputs also qualifies
            self.assertTrue(evidence.is_measured_evidence_record(record, active, accepted, records), record["id"])
        project = workflow.revise(self.store, pid, project["revision"], "reopen", "test", "data", "Reopen")
        manifest = self.cli("camels-prepare", "--input", str(self.raw))["manifest"]
        project = workflow.submit(self.store, pid, project["revision"], "data-again", "test",
                                  manifest | {"quality_limits": f"{manifest['quality_limits']} Re-reviewed."})
        workflow.decide(self.store, pid, project["revision"], "g3-again", "test", "accepted", "Re-reviewed",
                        "not_evaluated")
        records = self.store.records(pid)
        active, accepted = workflow.current_artifacts(records), workflow.accepted_inputs(records)
        self.assertNotIn("analysis", accepted)
        for record in runs:  # runs on the discarded inputs no longer pin the accepted data
            self.assertFalse(evidence.is_measured_evidence_record(record, active, accepted, records), record["id"])

    def test_failed_attempt_is_recorded_and_may_be_retried(self):
        self.prepare_reserved()
        project = self.reviewed_run()
        self.evaluator.side_effect = camels_kr.PilotError("CAMELS-KR worker produced no report (exit 66).")
        out = self.cli("camels-eval-reserved", project["id"], "--revision", str(project["revision"]), "--actor",
                       "test", "--request-id", "bad", "--confirm-reserved-once", status=1)
        self.assertEqual(out["evaluation"]["status"], "failed")
        failed = self.store.records(project["id"])[-1]
        self.assertIn("exit 66", failed["payload"]["error"])
        self.evaluator.side_effect = self.isolated
        project = self.evaluate(self.store.project(project["id"]), request_id="good")
        retried = self.store.records(project["id"])[-1]["payload"]
        self.assertEqual((retried["status"], retried["prior_failed_attempts"]), ("succeeded", [failed["id"]]))

    def test_reserved_evaluation_travels_in_the_empirical_bundle(self):
        self.prepare_reserved()
        project = self.reviewed_run()
        project = self.evaluate(project)
        evaluation_id = self.store.records(project["id"])[-1]["id"]

        def claims(_project):
            return [{"id": "transfer", "text": "The frozen seasonal predictor did not transfer.",
                     "claim_type": "predictive", "evidence_ids": [], "counter_evidence_ids": [evaluation_id],
                     "status": "contradicted", "limitations": "One reserved gauge."}]

        project = self.finish(project, outcome="contradictory", claims=claims)
        project = self.cli("approve-export", project["id"], "--revision", str(project["revision"]), "--actor",
                           "test", "--rights-checked", "--reason", "Local only", "--request-id", "approve")
        saved = self.cli("export", project["id"], "--revision", str(project["revision"]))
        contents = json.loads(Path(saved["path"]).read_text())["contents"]
        self.assertEqual(contents["reserved_evaluations"][0]["id"], evaluation_id)
        self.assertEqual(contents["evidence_records"], [])
        report = self.cli("verify-export", "--input", saved["path"])
        self.assertEqual((report["scope"], report["re_executed"], report["reserved_evaluations"]),
                         ("empirical_local_bundle", False, 1))
        self.assertIn("Reserved-basin evaluation recorded", contents["evidence_level"]["label_en"])

    def test_api_reports_failed_and_succeeded_reserved_attempts(self):
        from types import SimpleNamespace

        from apps.api.server import LabHandler
        from tests.test_dashboard import WireRequest

        token = "test-csrf-token-0123456789abcdef"

        def post(path, body):
            payload = json.dumps(body).encode()
            raw = (f"POST {path} HTTP/1.1\r\nHost: 127.0.0.1:8765\r\nOrigin: http://127.0.0.1:8765\r\n"
                   f"Content-Type: application/json\r\nContent-Length: {len(payload)}\r\nX-OAL-Token: {token}"
                   "\r\n\r\n").encode() + payload
            wire = WireRequest(raw)
            LabHandler(wire, ("127.0.0.1", 1000), SimpleNamespace(server_port=8765), store=self.store,
                       csrf_token=token)
            head, response = wire.output.getvalue().decode().split("\r\n\r\n", 1)
            return int(head.split()[1]), json.loads(response)

        self.prepare_reserved()
        project = self.reviewed_run()
        route = f"/api/v1/projects/{project['id']}/analyze"
        self.evaluator.side_effect = camels_kr.PilotError("Invalid CAMELS-KR worker JSON.")
        status, failed = post(route, {"revision": project["revision"], "actor": "test",
                                      "method": "camels-eval-reserved", "confirm_reserved_once": True})
        self.assertEqual((status, failed["evaluation"]["status"]), (200, "failed"))
        self.assertIn("worker JSON", failed["evaluation"]["error"])
        self.evaluator.side_effect = self.isolated
        status, done = post(route, {"revision": failed["revision"], "actor": "test",
                                    "method": "camels-eval-reserved", "confirm_reserved_once": True,
                                    "reserved_sha256": self.reserved_sha})
        self.assertEqual((status, done["evaluation"]["status"]), (200, "succeeded"))
        status, refused = post(route, {"revision": done["revision"], "actor": "test",
                                       "method": "camels-eval-reserved", "confirm_reserved_once": True})
        self.assertEqual(status, 422)
        self.assertIn("already evaluated", refused["error"]["message"])


class RetrievalProvenanceTests(unittest.TestCase):
    """N19: the only reproducible retrieval recipe lives in code and agrees with the pinned worker."""

    def test_constants_match_the_pinned_worker_member(self):
        from workers import _camels_worker

        # Compare against the worker module itself: PilotCase patches camels_kr, never this module.
        self.assertEqual(camels_pilot.PINNED_MEMBER_SHA256, _camels_worker.MEMBER_SHA256)
        self.assertEqual(camels_pilot.PINNED_MEMBER_BYTES, _camels_worker.MEMBER_BYTES)
        record = camels_pilot.RECORD_ID
        self.assertTrue(camels_pilot.SOURCE.endswith(f"zenodo.{record}"))
        for url in (camels_pilot.ARCHIVE_URL, camels_pilot.FILE_MANIFEST_URL, camels_pilot.DATA_GUIDE_URL):
            self.assertIn(f"/records/{record}", url)
        start, end = camels_pilot.MEMBER_RANGE
        self.assertEqual((start, end), (17886528, 17960349))
        self.assertEqual(end - start + 1, camels_pilot.MEMBER_COMPRESSED_BYTES)
        self.assertRegex(camels_pilot.MEMBER_COMPRESSED_SHA256, "^[0-9a-f]{64}$")
        self.assertRegex(camels_pilot.ARCHIVE_MD5, "^[0-9a-f]{32}$")
        self.assertEqual(camels_pilot.LICENSE, camels_pilot.manifest("2026-11-28")["license"])
        self.assertEqual(camels_pilot.LICENSE_CHECKED_ON, "2026-11-28")
        self.assertEqual([g["gauge"] for g in camels_pilot.GAUGE_INVENTORY], ["1001620", camels_pilot.RESERVED_GAUGE])
        self.assertTrue(all(g["inventory"].startswith("https://") for g in camels_pilot.GAUGE_INVENTORY))

    def test_cli_prints_the_recipe_without_network(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = io.StringIO()
            with redirect_stdout(out), redirect_stderr(io.StringIO()):
                self.assertEqual(main(["--data-dir", str(Path(tmp) / "lab"), "camels-plan", "retrieval"]), 0)
        printed = json.loads(out.getvalue())
        self.assertEqual(printed, camels_pilot.retrieval())
        self.assertEqual(printed["network"], "not_performed")
        self.assertEqual(printed["range_request"]["range"], "bytes=17886528-17960349")
        self.assertEqual(printed["member"]["path"], camels_pilot.MEMBER)
