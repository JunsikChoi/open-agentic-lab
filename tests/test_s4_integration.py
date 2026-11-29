"""End-to-end integration tests for S4 wiring: variable-stars pilot, API, CLI, and Portal P1 CLI."""
from __future__ import annotations

import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from http import HTTPStatus
from pathlib import Path

from apps.api.server import LabHandler
from apps.cli.__main__ import main as cli_main
from packages.discovery import candidates, public_brief
from packages.research_core import variable_stars_pilot, workflow
from packages.research_core.store import Store
from packages.research_core.workbench import lab_summary, project_workbench
from tests.test_dashboard import WireRequest
from tests.test_variable_stars import DEVELOPMENT, RESERVED


class S4IntegrationTests(unittest.TestCase):
    TOKEN = "test-s4-csrf-token-0123456789abcdef"

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.store = Store(self.root / "lab")
        self.dev_csv = self.root / "dev.csv"
        self.dev_csv.write_bytes(DEVELOPMENT)
        self.res_csv = self.root / "res.csv"
        self.res_csv.write_bytes(RESERVED)
        self.dev_sha = hashlib.sha256(DEVELOPMENT).hexdigest()
        self.res_sha = hashlib.sha256(RESERVED).hexdigest()

    def cli(self, *args, status=0):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = cli_main(["--data-dir", str(self.store.directory), *args])
        self.assertEqual(code, status, err.getvalue())
        return json.loads(out.getvalue()) if out.getvalue() else err.getvalue()

    def request(self, method: str, path: str, body: dict | None = None, *, token: str | None = "default"):
        from types import SimpleNamespace

        headers = {"Host": "127.0.0.1:8765"}
        raw_body = b""
        if method == "POST":
            raw_body = json.dumps(body or {}).encode("utf-8")
            headers["Origin"] = "http://127.0.0.1:8765"
            headers["Sec-Fetch-Site"] = "same-origin"
            headers["Content-Type"] = "application/json"
            headers["Content-Length"] = str(len(raw_body))
            if token == "default":
                headers["X-OAL-Token"] = self.TOKEN
            elif token is not None:
                headers["X-OAL-Token"] = token
        head = f"{method} {path} HTTP/1.1\r\n" + "".join(f"{k}: {v}\r\n" for k, v in headers.items()) + "\r\n"
        wire = WireRequest(head.encode("utf-8") + raw_body)
        server = SimpleNamespace(server_port=8765, server_name="127.0.0.1")
        LabHandler(wire, ("127.0.0.1", 55555), server, store=self.store, csrf_token=self.TOKEN)
        response_head, _, response_body = wire.output.getvalue().partition(b"\r\n\r\n")
        status = int(response_head.splitlines()[0].split()[1])
        return status, json.loads(response_body.decode("utf-8"))

    def advance(self, project: dict, stage: str, content: dict, outcome: str = "not_evaluated") -> dict:
        project = workflow.submit(self.store, project["id"], project["revision"], f"s-{stage}-{project['revision']}",
                                  "investigator", content)
        return workflow.decide(self.store, project["id"], project["revision"], f"d-{stage}-{project['revision']}",
                               "investigator", "accepted", "Reviewed in integration test.", outcome)

    def test_variable_stars_full_lifecycle_api_manifest_and_portal_cli(self):
        prep_dev = self.cli("stars-prepare", "--input", str(self.dev_csv), "--sha256", self.dev_sha)
        prep_res = self.cli("stars-prepare-reserved", "--input", str(self.res_csv), "--sha256", self.res_sha)
        self.assertEqual(prep_dev["sha256"], self.dev_sha)
        self.assertEqual(prep_res["inspection"], "header_only")

        summary = lab_summary(self.store)
        self.assertEqual(summary["variable_stars_prepared"], {"development": [self.dev_sha], "reserved": [self.res_sha]})

        project = self.store.create_project(
            title="Invented Variable Stars Integration",
            domain="observational_astronomy",
            question="Does a primary-survey phase template predict confirmation magnitudes better than a flat null?",
            actor="investigator",
            request_id="create-stars",
        )
        wb_lit = project_workbench(self.store, project["id"])
        self.assertIn("variable_stars", wb_lit["templates"])
        project = self.advance(project, "literature", self.cli("stars-plan", "literature"))
        project = self.advance(project, "hypothesis", self.cli("stars-plan", "hypothesis"))
        manifest_doc = variable_stars_pilot.manifest(
            "2026-11-29", self.dev_sha, "Invented integration light curves",
            "https://example.org/invented-stars", "CC0-1.0", "HJD 2457000-2458800",
        )
        project = self.advance(project, "data", manifest_doc)

        wb_analysis = project_workbench(self.store, project["id"])
        stars_method = next(m for m in wb_analysis["analysis"]["methods"] if m["id"] == "variable-stars-run")
        self.assertTrue(stars_method["eligible"], stars_method["reason"])

        status, analyzed = self.request("POST", f"/api/v1/projects/{project['id']}/analyze", {
            "revision": project["revision"], "actor": "investigator", "method": "variable-stars-run",
            "request_id": "api-stars-run",
        })
        self.assertEqual(status, HTTPStatus.OK)
        self.assertEqual(analyzed["status"], "review_pending")

        project = workflow.decide(self.store, project["id"], analyzed["revision"], "g4-stars", "investigator",
                                  "accepted", "Development run verified.")
        wb_post_g4 = project_workbench(self.store, project["id"])
        action = wb_post_g4["reserved_evaluation_action"]
        self.assertIsNotNone(action)
        self.assertEqual(action["method"], "variable-stars-eval-reserved")
        self.assertTrue(action["eligible"], action["reason"])
        self.assertEqual(action["prepared_reserved_sha256"], [self.res_sha])

        status, reserved_resp = self.request("POST", f"/api/v1/projects/{project['id']}/analyze", {
            "revision": project["revision"], "actor": "investigator", "method": "variable-stars-eval-reserved",
            "confirm_reserved_once": True, "reserved_sha256": self.res_sha, "request_id": "api-stars-res",
        })
        self.assertEqual(status, HTTPStatus.OK)
        self.assertEqual(reserved_resp["evaluation"]["status"], "succeeded")

        wb_res = project_workbench(self.store, project["id"])
        self.assertIn("Reserved-sample evaluation recorded", wb_res["evidence"]["label_en"])
        self.assertIn("예비 표본 평가 기록됨", wb_res["evidence"]["label_ko"])
        self.assertFalse(wb_res["reserved_evaluation_action"]["eligible"])

        # Second reserved evaluation is refused.
        status_dup, _ = self.request("POST", f"/api/v1/projects/{project['id']}/analyze", {
            "revision": reserved_resp["revision"], "actor": "investigator", "method": "variable-stars-eval-reserved",
            "confirm_reserved_once": True, "request_id": "api-stars-res-2",
        })
        self.assertEqual(status_dup, HTTPStatus.UNPROCESSABLE_ENTITY)

        # Complete G5..G7 and approve export.
        project = self.advance(reserved_resp, "validation", {
            "checks": "Development and reserved samples checked.",
            "independence": "Reserved objects disjoint from development.",
            "limitations": "Invented software fixture.",
        }, outcome="supportive")
        project = self.advance(project, "manuscript", {
            "draft": "Invented draft text.",
            "claim": "Phase template outperformed flat baseline on invented fixture.",
            "basis_stage": "analysis",
            "limitations": "Invented fixture limitations.",
            "ai_disclosure": "No model used.",
        })
        project = self.advance(project, "review", {
            "findings": "Integration test review.",
            "independence": "Software test.",
            "conflicts": "None.",
            "limitations": "Software test only.",
        })
        project = workflow.approve_export(self.store, project["id"], project["revision"], "approve-exp",
                                          "investigator", "Rights checked.", True)
        bundle = workflow.export_bundle(self.store, project["id"], project["revision"])
        verified = workflow.verify_bundle(bundle)
        self.assertTrue(verified["verified"])
        self.assertEqual(verified["scope"], "empirical_local_bundle")

        # Portal P1 public-manifest preview API (does not auto-publish; refuses extra fields).
        bad_status, _ = self.request("POST", f"/api/v1/projects/{project['id']}/public-manifest", {
            "revision": project["revision"], "manifest_id": "stars-invented-1", "title": "Invented Stars",
            "rights_statement": "CC0-1.0 test metadata.", "extra_field": "nope",
        })
        self.assertEqual(bad_status, HTTPStatus.BAD_REQUEST)

        m_status, manifest_resp = self.request("POST", f"/api/v1/projects/{project['id']}/public-manifest", {
            "revision": project["revision"], "manifest_id": "stars-invented-1", "title": "Invented Stars Result",
            "rights_statement": "CC0-1.0 test metadata.", "candidate_id": "variable-stars",
        })
        self.assertEqual(m_status, HTTPStatus.OK)
        self.assertEqual(manifest_resp["scope"], "local_preview_only")
        self.assertEqual(manifest_resp["manifest"]["method"]["id"], "oal.variable_stars.phase_template")
        self.assertEqual(manifest_resp["manifest"]["reproductions_summary"]["reserved_evaluations_succeeded"], 1)

        # CLI public-manifest matches API output.
        cli_manifest = self.cli(
            "public-manifest", project["id"], "--revision", str(project["revision"]),
            "--manifest-id", "stars-invented-1", "--title", "Invented Stars Result",
            "--rights", "CC0-1.0 test metadata.", "--candidate-id", "variable-stars",
        )
        self.assertEqual(cli_manifest["sha256"], manifest_resp["sha256"])

        # Portal CLI --results builds the public results page cleanly.
        results_dir = self.root / "portal-results"
        results_dir.mkdir()
        (results_dir / "stars-invented-1.json").write_text(manifest_resp["canonical_json"], encoding="utf-8")
        portal_out = self.root / "portal-site"
        proc = subprocess.run(
            [sys.executable, "-m", "apps.portal", str(portal_out), "--results", str(results_dir)],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue((portal_out / "result-stars-invented-1.html").is_file())
        self.assertTrue((portal_out / "result-stars-invented-1.ko.html").is_file())

    def test_import_brief_api_and_cli_are_data_only(self):
        row = next(c for c in candidates() if c["id"] == "variable-stars")
        wrapped = public_brief(row)
        status, resp = self.request("POST", "/api/v1/interchange/import-brief", {"brief": wrapped})
        self.assertEqual(status, HTTPStatus.OK)
        self.assertEqual((resp["data_only"], resp["permissions_granted"], resp["relation"]),
                         (True, [], "identical_to_installed"))
        self.assertEqual(self.request("POST", "/api/v1/interchange/import-brief", {"brief": wrapped}, token=None)[0],
                         HTTPStatus.FORBIDDEN)
        self.assertEqual(self.request("POST", "/api/v1/interchange/import-brief", {"brief": "bad"})[0],
                         HTTPStatus.BAD_REQUEST)
        brief_path = self.root / "brief.json"
        brief_path.write_text(json.dumps(wrapped), encoding="utf-8")
        cli_resp = self.cli("import-brief", "--input", str(brief_path))
        self.assertEqual(cli_resp, resp)

    def test_stars_cli_run_and_eval_reserved(self):
        self.cli("stars-prepare", "--input", str(self.dev_csv))
        self.cli("stars-prepare-reserved", "--input", str(self.res_csv))
        project = self.store.create_project(
            title="CLI Variable Stars", domain="observational_astronomy",
            question="CLI test question?", actor="op", request_id="cli-stars-create",
        )
        project = self.advance(project, "literature", variable_stars_pilot.literature())
        project = self.advance(project, "hypothesis", variable_stars_pilot.hypothesis())
        project = self.advance(project, "data", variable_stars_pilot.manifest(
            "2026-11-29", self.dev_sha, "CLI sample", "https://example.org/cli", "CC0-1.0", "HJD 2457000-2458800",
        ))
        ran = self.cli("stars-run", project["id"], "--revision", str(project["revision"]),
                       "--actor", "op", "--request-id", "cli-run")
        self.assertEqual(ran["status"], "review_pending")
        project = workflow.decide(self.store, project["id"], ran["revision"], "cli-g4", "op", "accepted", "ok")
        evaluated = self.cli("stars-eval-reserved", project["id"], "--revision", str(project["revision"]),
                             "--actor", "op", "--request-id", "cli-res", "--confirm-reserved-once")
        self.assertEqual(evaluated["evaluation"]["status"], "succeeded")


if __name__ == "__main__":
    unittest.main()
