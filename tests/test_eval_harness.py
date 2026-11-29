import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from packages.discovery import synthesis
from packages.evaluation import CHECKS, run_suite


class HarnessTests(unittest.TestCase):
    def setUp(self):
        for target in ("http.client.HTTPSConnection", "http.client.HTTPConnection"):
            guard = patch(target, side_effect=AssertionError("live network call attempted"))
            guard.start()
            self.addCleanup(guard.stop)

    def results(self):
        report = run_suite()
        return report, {item["id"]: item for item in report["checks"]}

    def test_all_offline_checks_pass_and_cover_four_areas(self):
        report, checks = self.results()
        failures = [item for item in report["checks"] if not item["passed"]]
        self.assertEqual(failures, [])
        self.assertEqual((report["passed"], report["total"], report["all_passed"]), (len(CHECKS), len(CHECKS), True))
        self.assertEqual({item["category"] for item in checks.values()},
                         {"prompt_injection", "citation_grounding", "evidence_promotion", "schema"})
        self.assertEqual(report["network"], "none")
        self.assertEqual(len(json.loads(json.dumps(report))["checks"]), len(CHECKS))

    def test_disabled_grounding_is_detected(self):
        original = synthesis.validate_output
        fake = {"arxiv_id": "9999.99999", "version": None, "title": "Invented", "authors": [], "author_count": 0,
                "published": None, "updated": None, "categories": [], "summary": "", "url": "", "pdf_url": ""}
        with patch.object(synthesis, "validate_output", lambda raw, papers: original(raw, [*papers, fake])):
            report, checks = self.results()
        self.assertFalse(checks["grounding.hallucinated_rejected"]["passed"])
        self.assertFalse(report["all_passed"])

    def test_untrusted_text_in_system_prompt_is_detected(self):
        original = synthesis.build_messages

        def leaky(definition, papers, focus):
            messages = original(definition, papers, focus)
            messages[0] = {"role": "system", "content": synthesis.SYSTEM + json.dumps(papers)}
            return messages

        with patch.object(synthesis, "build_messages", leaky):
            _, checks = self.results()
        self.assertFalse(checks["injection.prompt_isolation"]["passed"])

    def test_cli_runs_without_creating_a_lab(self):
        with tempfile.TemporaryDirectory() as folder:
            private = Path(folder) / "lab"
            proc = subprocess.run([sys.executable, "-m", "apps.cli", "eval-harness"], capture_output=True, text=True,
                                  timeout=60, env={**os.environ, "OAL_DATA_DIR": str(private)})
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertTrue(json.loads(proc.stdout)["all_passed"])
            self.assertFalse(private.exists())


if __name__ == "__main__":
    unittest.main()
