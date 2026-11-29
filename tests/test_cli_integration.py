"""Exercise the operator commands as a caller, across package boundaries."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class OperatorTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.private = Path(temp.name) / "lab"
        self.env = {**os.environ, "OAL_DATA_DIR": str(self.private)}

    def cli(self, *args, success=True):
        proc = subprocess.run([sys.executable, "-m", "apps.cli", *args], env=self.env,
                              capture_output=True, text=True, timeout=10)
        if success:
            self.assertEqual(proc.returncode, 0, proc.stderr)
            return json.loads(proc.stdout)
        self.assertNotEqual(proc.returncode, 0)
        self.assertNotIn("Traceback", proc.stderr)
        return proc.stderr

    def create(self):
        return self.cli("create", "--title", "Fixture reproducibility", "--question",
                        "Can a second execution reproduce the synthetic comparison?",
                        "--domain", "energy_data", "--actor", "Operator", "--request-id", "create")

    def test_fresh_lab_project_and_revision_guards(self):
        self.assertEqual(len(self.cli("candidates")), 5)
        self.assertFalse(self.private.exists())
        self.assertEqual(self.cli("init")["mode"], "local")
        self.assertEqual(self.cli("list"), [])
        project = self.create()
        self.assertEqual(self.create(), project)
        self.cli("export", project["id"], "--revision", "1", success=False)
        self.assertFalse((self.private / "exports").exists())
        self.cli("decide", project["id"], "accepted", "--reason", "No source present",
                 "--revision", "1", "--actor", "Operator", "--request-id", "gate", success=False)
        state = self.cli("show", project["id"])
        self.assertEqual(state["project"]["stage"], "literature")
        self.assertEqual(len(state["records"]), 1)

    def test_public_snapshot_to_private_review(self):
        candidate, = self.cli("candidates", "--domain", "hydrology")
        notes = Path(self.private.parent) / "checks.json"
        notes.write_text(json.dumps(dict.fromkeys(
            ("source", "novelty", "data_rights", "validation"), "Synthetic software test note.")))
        cmd = ["accept", candidate["id"], "--sha256", candidate["sha256"], "--actor", "Test operator",
               "--request-id", "test-intake", "--reason", "Software test only", "--checks", str(notes)]
        project = self.cli(*cmd)
        self.assertEqual(self.cli(*cmd), project)
        self.assertEqual(project["origin"]["candidate"]["sha256"], candidate["sha256"])
        self.assertEqual(project["stage"], "literature")

    @unittest.skipUnless(sys.platform == "linux", "fixture execution requires Linux")
    def test_reviewed_walkthrough_and_revision_bound_local_export(self):
        project = self.create()
        pid = project["id"]
        for stage in ("literature", "hypothesis", "data", "analysis", "validation", "manuscript", "review"):
            self.assertEqual(project["stage"], stage)
            actor = ["--actor", "Integration test"]
            version = ["--revision", str(project["revision"])]
            if stage == "hypothesis":
                project = self.cli("suggest", pid, "methodologist", *version, *actor, "--request-id", "mock")
                version = ["--revision", str(project["revision"])]
            if stage == "analysis":
                project = self.cli("fixture", pid, *version, *actor, "--request-id", "fixture")
            else:
                template = self.cli("fixture-template", stage)
                doc = self.private.parent / f"{stage}.json"
                doc.write_text(json.dumps(template))
                project = self.cli("submit", pid, *version, *actor, "--input", str(doc), "--request-id", stage)
            self.assertEqual(project["status"], "review_pending")
            params = ["--outcome", "inconclusive"] if stage == "validation" else []
            project = self.cli("decide", pid, "accepted", "--revision", str(project["revision"]), *actor,
                               "--reason", "Synthetic integration test", "--request-id", f"approve-{stage}", *params)
        self.assertEqual(project["stage"], "ready")
        self.cli("export", pid, "--revision", str(project["revision"]), success=False)
        project = self.cli("approve-export", pid, "--revision", str(project["revision"]), "--actor", "Test",
                           "--rights-checked", "--reason", "Only the local tutorial", "--request-id", "local")
        output = self.cli("export", pid, "--revision", str(project["revision"]))
        self.assertEqual(self.cli("export", pid, "--revision", str(project["revision"])), output)
        path = Path(output["path"])
        self.assertEqual(path.parent, self.private / "exports")
        contents = json.loads(path.read_text())["contents"]
        self.assertEqual(contents["empirical_outcome"], "not_evaluated")
        self.assertEqual(contents["stages"]["analysis"]["artifact"]["payload"]["result"]["metrics"],
                         {"baseline_mae": 1.7, "prediction_mae": 0.7})
        self.assertNotIn("provider_run", path.read_text())
        self.assertEqual(self.cli("verify-export", "--input", str(path))["metrics"],
                         {"baseline_mae": 1.7, "prediction_mae": 0.7})
        run = next(r for r in self.cli("show", pid)["records"] if r["kind"] == "run")
        report = self.private.parent / "reproduction.json"
        report.write_text(json.dumps({
            "reproducer": "Second operator", "analysis_record_id": run["id"],
            "method_sha256": run["payload"]["result"]["method"]["sha256"], "dataset_sha256": "e" * 64,
            "independent_data": True, "outcome": "reproduced", "metrics": {"prediction_mae": 0.7},
            "notes": "Synthetic integration test."}))
        project = self.cli("record-reproduction", pid, "--revision", str(project["revision"]), "--actor", "Test",
                           "--input", str(report), "--request-id", "repro")
        self.assertEqual(project["status"], "draft")
        self.cli("export", pid, "--revision", str(project["revision"]), success=False)
        self.cli("revise", pid, "manuscript", "--revision", str(project["revision"]), "--actor", "Test",
                 "--reason", "Amend the wording", "--request-id", "revision")
        self.cli("export", pid, "--revision", str(project["revision"]), success=False)

    def test_reserved_evaluation_requires_explicit_confirmation(self):
        project = self.create()
        args = ["camels-eval-reserved", project["id"], "--revision", "1", "--actor", "Test", "--request-id", "r"]
        self.assertIn("--confirm-reserved-once", self.cli(*args, success=False))
        self.assertIn("accepted G4", self.cli(*args, "--confirm-reserved-once", success=False))
        self.assertEqual(len(self.cli("show", project["id"])["records"]), 1)
        missing = self.private.parent / "absent.csv"
        self.assertIn("Error", self.cli("camels-prepare-reserved", "--input", str(missing), success=False))

    def test_offline_metadata_never_needs_a_provider(self):
        metadata = self.cli("metadata", "energy_data")
        self.assertEqual(metadata["status"], "empty")
        self.assertIsNone(metadata["snapshot_revision"])
        self.assertEqual(metadata["items"], [])
