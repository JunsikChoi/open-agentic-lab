import hashlib
from copy import deepcopy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from packages.research_core import workflow as wf
from packages.research_core.store import Conflict, LabError, Store
from workers.fixture import FixtureError


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        lab = tempfile.TemporaryDirectory()
        self.addCleanup(lab.cleanup)
        self.store = Store(Path(lab.name))
        self.p = self.store.create_project(title="Check synthetic arithmetic", question="Does the fixture rerun?",
                                           domain="energy_data", actor="operator", request_id="start",
                                           origin={"private_note": "UNEXPORTED_ORIGIN"})

    def call(self, method, *args, **kwargs):
        self.p = method(self.store, self.p["id"], self.p["revision"], str(uuid4()), "operator", *args, **kwargs)
        return self.p

    def records(self):
        return self.store.records(self.p["id"])

    def to_stage(self, target):
        while self.p["stage"] != target:
            stage = self.p["stage"]
            if stage == "analysis":
                self.call(wf.fixture)
            else:
                self.call(wf.submit, wf.EXAMPLE_INPUTS[stage])
            self.call(wf.decide, "accepted", "Checked the synthetic example.",
                      "null" if stage == "validation" else "not_evaluated")

    def test_gates_and_current_human_export_approval(self):
        self.to_stage("ready")
        with self.assertRaises(LabError):
            wf.export_bundle(self.store, self.p["id"], self.p["revision"])
        with self.assertRaises(LabError):
            self.call(wf.approve_export, "Checked", False)
        self.call(wf.approve_export, "Reviewed all included text for rights and privacy.", True)
        bundle = wf.export_bundle(self.store, self.p["id"], self.p["revision"])
        self.assertEqual(bundle, wf.export_bundle(self.store, self.p["id"], self.p["revision"]))
        self.assertNotIn("UNEXPORTED_ORIGIN", json.dumps(bundle))
        self.assertEqual(bundle["contents"]["empirical_outcome"], "not_evaluated")
        stages = bundle["contents"]["stages"]
        for index, stage in enumerate(wf.ARTIFACT_KINDS, 1):
            artifact = stages[stage]["artifact"]
            decision = stages[stage]["decision"]["payload"]
            self.assertEqual(decision["gate"], f"G{index}")
            self.assertEqual(decision["artifact"], {"id": artifact["id"], "sha256": artifact["sha256"]})
        self.assertEqual(stages["validation"]["decision"]["payload"]["outcome"], "null")
        self.assertEqual(stages["validation"]["decision"]["payload"]["outcome_scope"], "illustrative")
        self.assertEqual(stages["manuscript"]["artifact"]["payload"]["evidence_class"], "demo")
        self.assertEqual(stages["manuscript"]["artifact"]["payload"]["claim_basis"],
                         stages["analysis"]["decision"]["payload"]["artifact"])
        draft_text = stages["manuscript"]["artifact"]["payload"]["content"]["draft"]
        self.assertEqual(bundle["approval"]["payload"]["draft_sha256"], hashlib.sha256(draft_text.encode()).hexdigest())
        approved = self.p["revision"]
        self.call(wf.revise, "hypothesis", "Change the endpoint")
        self.assertEqual(set(wf.accepted_inputs(self.records())), {"literature"})
        with self.assertRaises(Conflict):
            wf.export_bundle(self.store, self.p["id"], approved)
        with self.assertRaises(LabError):
            wf.export_bundle(self.store, self.p["id"], self.p["revision"])
        self.assertTrue(any(r["kind"] == "export_approval" for r in self.records()))

    def test_verify_export_recomputes_lineage_and_metrics(self):
        self.to_stage("ready")
        self.call(wf.approve_export, "Review completed", True)
        bundle = wf.export_bundle(self.store, self.p["id"], self.p["revision"])
        roundtrip = json.loads(json.dumps(bundle))
        report = wf.verify_bundle(roundtrip)
        self.assertTrue(report["verified"])
        self.assertEqual(report["metrics"], {"baseline_mae": 1.7, "prediction_mae": 0.7})

        changed = deepcopy(bundle)
        changed["contents"]["stages"]["analysis"]["artifact"]["payload"]["result"]["metrics"]["prediction_mae"] = 0
        with self.assertRaisesRegex(LabError, "digest"):
            wf.verify_bundle(changed)
        changed = deepcopy(bundle)
        approval = changed["approval"]
        approval["payload"]["draft_sha256"] = "0" * 64
        approval["sha256"] = wf.json_digest(approval["payload"])
        with self.assertRaisesRegex(LabError, "manuscript text digest"):
            wf.verify_bundle(changed)
        changed = deepcopy(bundle)
        gate = changed["contents"]["stages"]["review"]["decision"]
        gate["payload"]["artifact"]["sha256"] = "0" * 64
        gate["sha256"] = wf.json_digest(gate["payload"])
        approval = changed["approval"]
        approval["payload"]["bundle_sha256"] = wf.json_digest(changed["contents"])
        approval["sha256"] = wf.json_digest(approval["payload"])
        with self.assertRaisesRegex(LabError, "gate artifact digest"):
            wf.verify_bundle(changed)
        with patch("packages.research_core.reproduction.run_fixture") as rerun:
            report = deepcopy(bundle["contents"]["stages"]["analysis"]["artifact"]["payload"]["result"])
            report["metrics"]["baseline_mae"] = 9
            rerun.return_value = report
            with self.assertRaisesRegex(LabError, "rerun differs in metrics"):
                wf.verify_bundle(bundle)
        for invalid in ([], {"contents": {}}, {"contents": None, "approval": {}}, {"contents": [], "approval": []}):
            with self.subTest(invalid=invalid), self.assertRaises(LabError):
                wf.verify_bundle(invalid)

    def test_revision_and_missing_artifacts_cannot_be_accepted(self):
        with self.assertRaises(LabError):
            self.call(wf.decide, "accepted", "No document")
        with self.assertRaises(LabError):
            self.call(wf.revise, "review", "Skip stages")
        with self.assertRaises(LabError):
            self.call(wf.submit, {"citation": "Only a title"})
        self.call(wf.submit, wf.EXAMPLE_INPUTS["literature"])
        before = self.p["revision"]
        self.call(wf.decide, "changes_requested", "Add limitations")
        with self.assertRaises(Conflict):
            wf.decide(self.store, self.p["id"], before, "late", "reader", "accepted", "Stale approval")
        with self.assertRaises(LabError):
            self.call(wf.decide, "accepted", "Unchanged artifact")
        self.call(wf.submit, {**wf.EXAMPLE_INPUTS["literature"], "limitations": "Narrower coverage"})
        current = wf.current_artifacts(self.records())["literature"]
        first = next(r for r in self.records() if r["kind"] == "artifact")
        self.assertEqual(current["payload"]["supersedes"]["id"], first["id"])
        self.call(wf.decide, "paused", "Time budget reached")
        with self.assertRaises(LabError):
            self.call(wf.submit, wf.EXAMPLE_INPUTS["literature"])
        self.call(wf.revise, "literature", "Resume after reviewing scope", question="Revised question?")
        self.assertEqual(self.p["question"], "Revised question?")
        self.assertEqual(wf.current_artifacts(self.records()), {})

    def test_fixture_stops_at_wrong_stage_or_wrong_inputs(self):
        with self.assertRaises(LabError):
            self.call(wf.fixture)
        self.to_stage("data")
        with self.assertRaises(LabError):
            self.call(wf.submit, {**wf.EXAMPLE_INPUTS["data"], "kind": "public", "source": "https://example.org"})
        self.call(wf.submit, {**wf.EXAMPLE_INPUTS["data"], "sha256": "f" * 64})
        self.call(wf.decide, "accepted", "Recorded a different demo checksum")
        with patch.object(wf, "run_fixture") as run, self.assertRaises(LabError):
            self.call(wf.fixture)
        run.assert_not_called()
        with self.assertRaises(LabError):
            self.call(wf.submit, {"metrics": {"MAE": 1}})
        with self.assertRaises(LabError):
            self.call(wf.decide, "accepted", "No run")

    def test_confirmatory_split_and_public_provenance(self):
        self.to_stage("hypothesis")
        self.call(wf.submit, {**wf.EXAMPLE_INPUTS["hypothesis"], "study_type": "confirmatory"})
        self.call(wf.decide, "accepted", "Frozen protocol")
        manifest = {
            **wf.EXAMPLE_INPUTS["data"], "kind": "public", "observation_type": "observed",
            "provider": "Fixture example", "sha256": "a" * 64, "identifier": "test-fixture",
            "source": "https://example.org/test", "split": {"unit": "site", "development_ids": ["A"],
                                                             "evaluation_ids": ["B"]},
        }
        for wrong in ({"split": {}}, {"split": {**manifest["split"], "evaluation_ids": ["A"]}},
                      {"accessed_on": "unknown"}, {"source": "https://"}, {"source": "https://name:pw@host"},
                      {"observation_type": "simulated"}, {"identifier": "oal.demo.v1"}, {"sha256": wf.DEMO_SHA256}):
            with self.subTest(wrong=wrong), self.assertRaises(LabError):
                self.call(wf.submit, {**manifest, **wrong})
        self.call(wf.submit, manifest)
        self.call(wf.decide, "accepted", "Review recorded for the declared split")
        with patch.object(wf, "run_fixture") as run, self.assertRaises(LabError):
            self.call(wf.fixture)
        run.assert_not_called()

        self.call(wf.revise, "hypothesis", "Use another endpoint")
        self.call(wf.submit, {**wf.EXAMPLE_INPUTS["hypothesis"], "study_type": "confirmatory", "metric": "RMSE"})
        self.call(wf.decide, "accepted", "Updated protocol")
        with self.assertRaisesRegex(LabError, "previously frozen"):
            self.call(wf.submit, manifest)
        self.call(wf.submit, {**manifest, "split": {**manifest["split"], "evaluation_ids": ["C"]}})

    def test_failed_run_and_retry_replay(self):
        self.to_stage("analysis")
        args = self.store, self.p["id"], self.p["revision"], "one-run", "operator"
        with patch.object(wf, "run_fixture", side_effect=FixtureError("isolation unavailable")) as run:
            self.p = wf.fixture(*args)
            self.assertEqual(wf.fixture(*args), self.p)
            self.assertEqual(run.call_count, 1)
        failed = wf.current_artifacts(self.records())["analysis"]
        self.assertEqual(failed["payload"]["status"], "failed")
        with self.assertRaises(LabError):
            self.call(wf.decide, "accepted", "Failed run")
        self.call(wf.fixture)
        retried = wf.current_artifacts(self.records())["analysis"]
        self.assertEqual(retried["payload"]["supersedes"]["id"], failed["id"])
        self.assertEqual(len([r for r in self.records() if r["kind"] == "run"]), 2)

    def test_model_record_cannot_satisfy_gate(self):
        self.p = self.store.mutate(self.p["id"], self.p["revision"], "model", "mock", {}, lambda *_: (
            {}, [{"kind": "provider_run", "payload": {"stage": "literature", "evidence_class": "model_suggestion"}}]))
        self.assertFalse(wf.current_artifacts(self.records()))
        with self.assertRaises(LabError):
            self.call(wf.decide, "accepted", "A suggestion alone")
