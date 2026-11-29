"""Exercise the operator commands as a caller, across package boundaries."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
import contextlib
import io
import itertools
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from apps.cli.__main__ import main
from packages.discovery import arxiv
from packages.discovery.arxiv import ArxivLookup
from packages.evaluation.harness import atom_feed
from packages.research_core.store import Store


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

    def test_custom_domain_cached_papers_synthesis_and_acceptance(self):
        registry = self.cli("domains")
        self.assertEqual(len(registry["builtin"]), 5)
        self.cli("create", "--title", "T", "--question", "Q?", "--domain", "world_models", "--actor", "O",
                 "--request-id", "early", success=False)
        self.cli("domain-register", "--preset", "world_models", "--actor", "O", "--reason", "Reviewed scope.",
                 "--request-id", "register", success=False)
        domain = self.cli("domain-register", "--preset", "world_models", "--attest-benign", "--actor", "O",
                          "--reason", "Reviewed scope.", "--request-id", "register")
        self.assertEqual((domain["id"], domain["revision"]), ("world_models", 1))
        hazard = self.private.parent / "hazard.json"
        hazard.write_text(json.dumps({"id": "exploit_kits", "label_en": "Exploit kits", "label_ko": "x",
                                      "description": "Exploit development research.", "default_query": "exploit kit"}))
        self.assertIn("out of scope", self.cli("domain-register", "--input", str(hazard), "--attest-benign",
                                               "--actor", "O", "--reason", "r", "--request-id", "h", success=False))
        project = self.cli("create", "--title", "JEPA", "--question", "Does it transfer?", "--domain",
                           "world_models", "--actor", "O", "--request-id", "create-custom")
        self.assertEqual(project["domain"], "world_models")
        self.assertEqual(self.cli("arxiv-cache"), [])
        # Live search cannot run in tests; populate the private cache in-process with a scripted response.
        snapshot = ArxivLookup(Store(self.private), transport=lambda _path: atom_feed()).search("world_models")
        cached = self.cli("arxiv-cache", "--domain", "world_models")
        self.assertEqual([item["snapshot_id"] for item in cached], [snapshot["snapshot_id"]])
        self.assertEqual(self.cli("arxiv-cache", "--snapshot", snapshot["snapshot_id"])["paper_count"], 3)
        run = self.cli("synthesize", "world_models", "--snapshot", snapshot["snapshot_id"], "--arxiv-id",
                       "2401.00002", "--arxiv-id", "2401.00003", "--focus", "Held-out evaluation", "--actor", "O",
                       "--request-id", "synth")
        self.assertEqual((run["status"], len(run["proposals"])), ("succeeded", 2))
        candidate = self.cli("synthesized", "--domain", "world_models")[0]
        self.cli("synth-triage", candidate["id"], "deferred", "--triage-revision", "0", "--sha256",
                 candidate["sha256"], "--actor", "O", "--reason", "Read first", "--request-id", "triage")
        checks = self.private.parent / "synth-checks.json"
        checks.write_text(json.dumps(dict.fromkeys(("source", "novelty", "data_rights", "validation"), "Checked.")))
        accepted = self.cli("synth-accept", candidate["id"], "--sha256", candidate["sha256"], "--triage-revision", "1",
                            "--checks", str(checks), "--actor", "O", "--reason", "Verified.", "--request-id", "accept")
        self.assertEqual((accepted["origin"]["kind"], accepted["stage"]), ("synthesized_candidate", "literature"))

    def test_arxiv_search_command_in_process(self):
        # A subprocess cannot receive a scripted transport, so call the CLI entry point directly.
        def run(*args):
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = main(["--data-dir", str(self.private), *args])
            return code, out.getvalue(), err.getvalue()

        # Each clock reading advances 100 s, so the polite cooldown never blocks the next command.
        clock = patch.object(arxiv.time, "time", side_effect=itertools.count(1_800_000_000, 100))
        with patch.object(arxiv, "https_transport", return_value=atom_feed()) as transport, clock:
            code, out, _ = run("arxiv-search", "energy_data", "--query", "building load", "--max-results", "3",
                               "--category", "eess.SY", "--category", "stat.AP")
            self.assertEqual(code, 0)
            snapshot = json.loads(out)
            query = parse_qs(urlsplit(transport.call_args.args[0]).query)
            self.assertEqual(query["search_query"], ["(cat:eess.SY OR cat:stat.AP) AND (all:building AND all:load)"])
            self.assertEqual(query["max_results"], ["3"])
            self.assertEqual((snapshot["status"], snapshot["paper_count"]), ("ok", 3))
            code, out, _ = run("arxiv-search", "energy_data", "--query", "building load", "--all-categories")
            self.assertEqual(code, 0)
            self.assertEqual(json.loads(out)["search_query"], "all:building AND all:load")
            transport.side_effect = OSError("offline")
            code, out, err = run("arxiv-search", "energy_data")
            self.assertEqual((code, json.loads(out)["error"]), (1, "network_error"))
            self.assertIn("failed", err)
            code, _, err = run("arxiv-search", "energy_data", "--query", "pathogen gain-of-function")
            self.assertEqual(code, 1)
            self.assertIn("out of scope", err)
        self.assertEqual(len(self.cli("arxiv-cache", "--domain", "energy_data")), 3)

    def test_provider_settings_command(self):
        config = self.cli("provider-settings")
        self.assertEqual((config["max_project_calls"], config["max_role_calls"]), (12, 4))
        self.cli("provider-settings", "--set", "max_project_calls=500", "--actor", "O", "--request-id", "bad",
                 success=False)
        self.cli("provider-settings", "--set", "max_project_calls=20", success=False)
        updated = self.cli("provider-settings", "--set", "endpoint_url=http://127.0.0.1:1234", "--set",
                           "default_model=lab-model", "--set", "max_project_calls=20", "--actor", "O",
                           "--request-id", "settings")
        self.assertEqual((updated["endpoint_url"], updated["default_model"], updated["max_project_calls"]),
                         ("http://127.0.0.1:1234", "lab-model", 20))
        reset = self.cli("provider-settings", "--set", "max_project_calls=", "--actor", "O", "--request-id", "reset")
        self.assertEqual(reset["max_project_calls"], 12)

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
