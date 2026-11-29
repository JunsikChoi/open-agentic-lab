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


class JournalCase(unittest.TestCase):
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



class WorkflowTests(JournalCase):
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


class ClaimAndReproductionTests(JournalCase):
    """Multi-claim traceability and reproduction records on the synthetic walkthrough."""

    def stage_ids(self):
        return {stage: record["id"] for stage, record in wf.accepted_inputs(self.records()).items()}

    def claim(self, **changes):
        ids = self.stage_ids()
        base = {"id": "c1", "text": "The fixture reports two errors.", "claim_type": "descriptive",
                "evidence_ids": [ids["analysis"]], "counter_evidence_ids": [], "status": "supported",
                "limitations": "Synthetic rows only."}
        return base | changes

    def manuscript(self, claims):
        return {**wf.EXAMPLE_INPUTS["manuscript"], "claims": claims}

    def test_multi_claim_manuscript_resolves_evidence_and_graph_edges(self):
        from packages.research_core.workbench import project_workbench
        self.to_stage("manuscript")
        ids = self.stage_ids()
        claims = [
            self.claim(),
            self.claim(id="c2", text="The comparison is limited.", claim_type="methodological",
                       evidence_ids=[ids["validation"], ids["literature"]],
                       counter_evidence_ids=[ids["data"]], status="qualified"),
            self.claim(id="c3", text="No causal inference.", claim_type="causal", evidence_ids=[],
                       counter_evidence_ids=[ids["analysis"]], status="contradicted"),
            self.claim(id="c4", text="Novelty is unknown.", claim_type="novelty", evidence_ids=[],
                       status="insufficient"),
        ]
        # A mixed result may cite the same record on both sides of a qualified claim.
        claims.append(self.claim(id="c5", text="Mixed.", status="qualified", counter_evidence_ids=[ids["analysis"]]))
        self.call(wf.submit, self.manuscript(claims))
        manuscript = wf.current_artifacts(self.records())["manuscript"]
        refs = manuscript["payload"]["claim_refs"]
        by_id = {r["id"]: r for r in self.records()}
        self.assertEqual([r["claim_id"] for r in refs], ["c1", "c2", "c3", "c4", "c5"])
        self.assertEqual(refs[1]["supports"], [{"id": i, "sha256": by_id[i]["sha256"]}
                                               for i in (ids["validation"], ids["literature"])])
        self.assertEqual(refs[1]["contradicts"], [{"id": ids["data"], "sha256": by_id[ids["data"]]["sha256"]}])

        wb = project_workbench(self.store, self.p["id"])
        edges = {(e["from"], e["to"], e["relation"]) for e in wb["graph"]["edges"]}
        self.assertIn((ids["analysis"], manuscript["id"], "supports"), edges)
        self.assertIn((ids["data"], manuscript["id"], "contradicts"), edges)
        self.assertIn((ids["analysis"], manuscript["id"], "contradicts"), edges)
        self.assertEqual([c["id"] for c in wb["claims"]], ["c1", "c2", "c3", "c4", "c5"])
        self.assertEqual(wb["claims"][1]["evidence_records"][0]["id"], ids["validation"])
        self.assertEqual(wb["claims"][1]["evidence_records"][0]["standing"], "current_input")
        self.assertEqual(wb["claims"][1]["counter_evidence_records"][0]["kind"], "artifact")
        self.assertEqual(wb["claims"][0]["source"], "claims")

        # The accepted multi-claim manuscript still completes and exports as a synthetic walkthrough.
        self.call(wf.decide, "accepted", "Claims traced to records")
        self.to_stage("ready")
        self.call(wf.approve_export, "Reviewed", True)
        bundle = wf.export_bundle(self.store, self.p["id"], self.p["revision"])
        self.assertEqual(bundle["contents"]["kind"], "synthetic_software_walkthrough")
        self.assertTrue(wf.verify_bundle(json.loads(json.dumps(bundle)))["verified"])

    def test_invalid_claims_are_refused(self):
        self.to_stage("manuscript")
        ids = self.stage_ids()
        self.p = self.store.mutate(self.p["id"], self.p["revision"], "model", "mock", {}, lambda *_: (
            {}, [{"kind": "provider_run", "payload": {"stage": "manuscript", "evidence_class": "model_suggestion"}}]))
        suggestion = self.records()[-1]["id"]
        decision = next(r["id"] for r in self.records() if r["kind"] == "gate_decision")
        cases = {
            "unknown record": [self.claim(evidence_ids=["no-such-record"])],
            "model suggestion": [self.claim(evidence_ids=[suggestion])],
            "reviewer decision": [self.claim(counter_evidence_ids=[decision])],
            "duplicate claim ID": [self.claim(), self.claim()],
            "claim_type": [self.claim(claim_type="anecdotal")],
            "status must": [self.claim(status="proven")],
            "lists no evidence": [self.claim(evidence_ids=[])],
            "no counter_evidence": [self.claim(status="contradicted")],
            "repeats": [self.claim(evidence_ids=[ids["analysis"], ids["analysis"]])],
            "fields": [{**self.claim(), "confidence": 0.9}],
            "1–200": [],
        }
        for message, claims in cases.items():
            with self.subTest(message=message), self.assertRaisesRegex(LabError, message):
                self.call(wf.submit, self.manuscript(claims))
        with self.assertRaisesRegex(LabError, "fields"):
            self.call(wf.submit, {**wf.EXAMPLE_INPUTS["manuscript"], "evidence": []})
        self.assertNotIn("manuscript", wf.current_artifacts(self.records()))

    def test_legacy_single_claim_is_normalized_without_invented_labels(self):
        from packages.research_core.workbench import project_workbench
        self.to_stage("manuscript")
        self.call(wf.submit, wf.EXAMPLE_INPUTS["manuscript"])
        manuscript = wf.current_artifacts(self.records())["manuscript"]
        self.assertNotIn("claim_refs", manuscript["payload"])
        claim, = project_workbench(self.store, self.p["id"])["claims"]
        self.assertEqual(claim["source"], "legacy_claim")
        self.assertEqual(claim["text"], wf.EXAMPLE_INPUTS["manuscript"]["claim"])
        self.assertIsNone(claim["claim_type"])
        self.assertIsNone(claim["status"])
        self.assertEqual(claim["evidence_ids"], [manuscript["payload"]["claim_basis"]["id"]])
        self.assertEqual(claim["evidence_records"][0]["kind"], "run")

    def reproduction(self, run_id, **changes):
        return {"reproducer": "Second investigator", "analysis_record_id": run_id, "method_sha256": "a" * 64,
                "dataset_sha256": "b" * 64, "independent_data": True, "outcome": "reproduced",
                "metrics": {"prediction_mae": 0.7, "baseline_mae": 1.7}, "notes": "Reran on another host."} | changes

    def test_synthetic_reproduction_stays_demo_and_lapses_export_approval(self):
        from packages.research_core.workbench import project_workbench
        self.to_stage("ready")
        run = wf.accepted_inputs(self.records())["analysis"]
        self.call(wf.approve_export, "Reviewed", True)
        self.assertEqual(self.p["status"], "approved")
        approved = self.p["revision"]
        self.call(wf.record_reproduction, self.reproduction(run["id"]))
        self.assertEqual(self.p["status"], "draft")
        with self.assertRaises(Conflict):
            wf.export_bundle(self.store, self.p["id"], approved)
        wb = project_workbench(self.store, self.p["id"])
        self.assertEqual(wb["evidence"]["level"], "DEMO")
        self.assertTrue(wb["evidence"]["synthetic"])
        report, = wb["reproductions"]
        self.assertEqual(report["evidence_class"], "demo")
        self.assertTrue(report["current_lineage"])
        edge = {(e["from"], e["to"], e["relation"]) for e in wb["graph"]["edges"]}
        self.assertIn((report["id"], run["id"], "reproduces"), edge)
        self.assertEqual(wb["records"][-1]["standing"], "current_lineage")

    def test_reproduction_validation(self):
        self.to_stage("analysis")
        with patch.object(wf, "run_fixture", side_effect=FixtureError("isolation unavailable")):
            self.call(wf.fixture)
        failed = wf.current_artifacts(self.records())["analysis"]
        self.call(wf.fixture)
        run = wf.current_artifacts(self.records())["analysis"]
        artifact = next(r for r in self.records() if r["kind"] == "artifact")
        dataset = run["payload"]["result"]["dataset_sha256"]
        cases = {
            "analysis run": {"analysis_record_id": artifact["id"]},
            "succeeded": {"analysis_record_id": failed["id"]},
            "independent_data cannot": {"dataset_sha256": dataset},
            "lowercase SHA-256": {"method_sha256": "A" * 64},
            "true or false": {"independent_data": "yes"},
            "outcome must": {"outcome": "confirmed"},
            "finite": {"metrics": {"mae": float("inf")}},
            "finite number": {"metrics": {"mae": 10 ** 400}},
            "metric 'flag'": {"metrics": {"flag": True}},
            "notes": {"notes": " "},
        }
        for message, change in cases.items():
            with self.subTest(message=message), self.assertRaisesRegex(LabError, message):
                self.call(wf.record_reproduction, self.reproduction(run["id"], **change))
        with self.assertRaisesRegex(LabError, "fields"):
            self.call(wf.record_reproduction, {**self.reproduction(run["id"]), "extra": 1})
        # Same data, a negative outcome and a different method are preserved as recorded.
        self.call(wf.record_reproduction, self.reproduction(
            run["id"], independent_data=False, dataset_sha256=dataset, outcome="contradictory",
            method_sha256=run["payload"]["result"]["method"]["sha256"]))
        body = self.records()[-1]["payload"]
        self.assertEqual((body["outcome"], body["dataset_matches_original"], body["method_matches_original"]),
                         ("contradictory", True, True))
        self.assertEqual(self.p["status"], "review_pending")
