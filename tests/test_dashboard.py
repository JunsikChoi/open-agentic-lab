import json
import sqlite3
import unittest
from functools import partial
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from types import SimpleNamespace
from unittest.mock import patch

from apps.api.server import LabHandler
from packages.discovery import arxiv
from packages.evaluation.harness import atom_feed
from packages.providers import suggest
from packages.research_core import workflow
from packages.research_core.store import Store


class WireRequest:
    """Supply real HTTP bytes to BaseHTTPRequestHandler when sockets are unavailable."""

    def __init__(self, message: bytes | str):
        self.input = BytesIO(message.encode() if isinstance(message, str) else message)
        self.output = BytesIO()

    def settimeout(self, timeout):
        pass

    def makefile(self, mode, *args):
        return self.input

    def sendall(self, data):
        self.output.write(data)


class DashboardTests(unittest.TestCase):
    TOKEN = "test-csrf-token-0123456789abcdef"

    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.store = Store(Path(directory.name))

    def request(
        self,
        path: str,
        method: str = "GET",
        *,
        headers: str = "Host: 127.0.0.1:8765",
        body: dict | None = None,
        token: str | None = None,
    ):
        extra = headers
        payload = b""
        if body is not None:
            payload = json.dumps(body).encode("utf-8")
            extra += f"\r\nContent-Type: application/json\r\nContent-Length: {len(payload)}"
        if token is not None:
            extra += f"\r\nX-OAL-Token: {token}"
        raw = f"{method} {path} HTTP/1.1\r\n{extra}\r\n\r\n".encode() + payload
        wire = WireRequest(raw)
        LabHandler(
            wire,
            ("127.0.0.1", 1000),
            SimpleNamespace(server_port=8765),
            store=self.store,
            csrf_token=self.TOKEN,
        )
        head, resp_body = wire.output.getvalue().decode().split("\r\n\r\n", 1)
        return int(head.split()[1]), head, resp_body

    def post(self, path: str, body: dict, *, token: str | None = TOKEN, headers: str = "Host: 127.0.0.1:8765\r\nOrigin: http://127.0.0.1:8765"):
        return self.request(path, "POST", headers=headers, body=body, token=token)

    def project(self, title: str, request_id: str = "create"):
        return self.store.create_project(
            title=title,
            domain="hydrology",
            question="Can the method be repeated?",
            actor="operator",
            request_id=request_id,
        )

    def test_spa_shell_health_and_lab_summary(self):
        status, headers, html = self.request("/")
        self.assertEqual(status, 200)
        self.assertIn('<div id="root"></div>', html)
        self.assertIn("Cache-Control: no-store", headers)
        self.assertIn("frame-ancestors 'none'", headers)
        self.assertEqual(self.request("/api/v1/health", method="HEAD")[2], "")

        lab_status, _, lab_raw = self.request("/api/v1/lab")
        self.assertEqual(lab_status, 200)
        lab = json.loads(lab_raw)
        self.assertEqual(lab["mode"], "local")
        self.assertEqual(lab["csrf_token"], self.TOKEN)
        self.assertIn("hydrology", lab["domains"])
        self.assertFalse(lab["llama_server"]["checked"])

        for route in ("/discover", "/projects", "/reviews", "/inputs", "/runs", "/activity", "/settings"):
            self.assertEqual(self.request(route)[0], 200)

    def test_origin_and_csrf_protection_on_writes(self):
        for headers in (
            "Host: attacker.invalid:8765",
            "Host: localhost:9999",
            "",
            "Host: 127.0.0.1:8765\r\nOrigin: https://untrusted.invalid",
            "Host: 127.0.0.1:8765\r\nSec-Fetch-Site: cross-site",
            "Host: 127.0.0.1:8765\r\nHost: attacker.invalid",
        ):
            with self.subTest(headers=headers):
                self.assertEqual(self.request("/api/v1/projects", headers=headers)[0], 403)

        # POST without CSRF token or with wrong token must be rejected.
        body = {"title": "Bad", "domain": "hydrology", "question": "Q?", "actor": "op"}
        self.assertEqual(self.post("/api/v1/projects", body, token=None)[0], 403)
        self.assertEqual(self.post("/api/v1/projects", body, token="wrong-token")[0], 403)
        self.assertEqual(
            self.post(
                "/api/v1/projects",
                body,
                headers="Host: 127.0.0.1:8765\r\nOrigin: https://evil.example",
            )[0],
            403,
        )
        self.assertEqual(self.request("/api/v1/projects", method="DELETE")[0], 405)
        self.assertEqual(self.store.projects(), [])

    def test_interactive_workbench_full_synthetic_flow_and_provenance(self):
        status, _, raw = self.post(
            "/api/v1/projects",
            {
                "title": "Interactive Walkthrough",
                "domain": "energy_data",
                "question": "Does the fixture reproduce cleanly?",
                "actor": "investigator",
                "request_id": "ui-create-1",
            },
        )
        self.assertEqual(status, 201)
        project = json.loads(raw)
        pid = project["id"]

        # Check initial workbench projection (L0)
        wb = json.loads(self.request(f"/api/v1/projects/{pid}/workbench")[2])
        self.assertEqual(wb["evidence"]["level"], "L0")
        self.assertFalse(wb["accounting"]["cost_known"])
        self.assertIn("fixture", wb["templates"])

        # Step through all 7 gates via HTTP API
        report = {
            "row_count": 10,
            "metrics": {"prediction_mae": 0.7, "baseline_mae": 1.7},
            "manifest": {"units": {"observed": "dimensionless"}},
            "limitations": ["Synthetic only"],
        }
        with patch.object(workflow, "run_fixture", return_value=report):
            for stage in workflow.ARTIFACT_KINDS:
                rev = project["revision"]
                if stage == "hypothesis":
                    # Invoke bounded mock role suggestion via API
                    s_status, _, s_raw = self.post(
                        f"/api/v1/projects/{pid}/suggest",
                        {"revision": rev, "actor": "investigator", "role": "methodologist"},
                    )
                    self.assertEqual(s_status, 200)
                    project = json.loads(s_raw)
                    rev = project["revision"]
                if stage == "analysis":
                    a_status, _, a_raw = self.post(
                        f"/api/v1/projects/{pid}/analyze",
                        {"revision": rev, "actor": "investigator", "method": "fixture"},
                    )
                    self.assertEqual(a_status, 200)
                    project = json.loads(a_raw)
                else:
                    sub_status, _, sub_raw = self.post(
                        f"/api/v1/projects/{pid}/submit",
                        {"revision": rev, "actor": "investigator", "content": workflow.EXAMPLE_INPUTS[stage]},
                    )
                    self.assertEqual(sub_status, 200)
                    project = json.loads(sub_raw)

                # Confirm review queue sees the pending project
                queue = json.loads(self.request("/api/v1/reviews")[2])
                self.assertTrue(any(item["project_id"] == pid for item in queue["gate_reviews"]))

                # Stale revision check returns 409 Conflict
                stale_status, _, _ = self.post(
                    f"/api/v1/projects/{pid}/decide",
                    {
                        "revision": rev,
                        "actor": "investigator",
                        "decision": "accepted",
                        "reason": "Stale attempt",
                    },
                )
                self.assertEqual(stale_status, 409)

                d_status, _, d_raw = self.post(
                    f"/api/v1/projects/{pid}/decide",
                    {
                        "revision": project["revision"],
                        "actor": "investigator",
                        "decision": "accepted",
                        "reason": f"Reviewed {stage}",
                        "outcome": "supportive" if stage == "validation" else "not_evaluated",
                    },
                )
                self.assertEqual(d_status, 200)
                project = json.loads(d_raw)

        # Workbench should report synthetic demo, USD 0 known cost, export eligible, and populated DAG
        wb_ready = json.loads(self.request(f"/api/v1/projects/{pid}/workbench")[2])
        self.assertTrue(wb_ready["evidence"]["synthetic"])
        self.assertEqual(wb_ready["evidence"]["level"], "DEMO")
        self.assertTrue(wb_ready["accounting"]["cost_known"])
        self.assertEqual(wb_ready["accounting"]["total_cost_usd"], 0)
        self.assertTrue(wb_ready["export"]["can_approve"])
        self.assertGreater(len(wb_ready["graph"]["nodes"]), 10)
        self.assertGreater(len(wb_ready["graph"]["edges"]), 10)

        # Approve & write local export bundle
        app_status, _, app_raw = self.post(
            f"/api/v1/projects/{pid}/approve-export",
            {
                "revision": project["revision"],
                "actor": "investigator",
                "reason": "Verified local synthetic walkthrough",
                "rights_checked": True,
            },
        )
        self.assertEqual(app_status, 200)
        project = json.loads(app_raw)

        exp_status, _, exp_raw = self.post(
            f"/api/v1/projects/{pid}/export",
            {"revision": project["revision"]},
        )
        self.assertEqual(exp_status, 200)
        exported = json.loads(exp_raw)
        self.assertEqual(exported["scope"], "local_export_only")
        self.assertTrue(Path(exported["path"]).is_file())

        # Reopen hypothesis stage and verify historical records stay preserved
        rev_status, _, rev_raw = self.post(
            f"/api/v1/projects/{pid}/revise",
            {
                "revision": project["revision"],
                "actor": "investigator",
                "stage": "hypothesis",
                "reason": "Check alternative baseline",
            },
        )
        self.assertEqual(rev_status, 200)
        self.assertEqual(json.loads(rev_raw)["stage"], "hypothesis")

        # Audit feed contains events
        feed = json.loads(self.request("/api/v1/activity?limit=50")[2])
        self.assertGreaterEqual(len(feed["items"]), 10)

    def test_reproduction_claims_and_reserved_routes(self):
        pid = self.project("Verification routes")["id"]
        report = {"reproducer": "Second lab", "analysis_record_id": "missing", "method_sha256": "a" * 64,
                  "dataset_sha256": "b" * 64, "independent_data": True, "outcome": "reproduced",
                  "metrics": {"mae": 1.0}, "notes": "API test"}
        route = f"/api/v1/projects/{pid}/reproductions"
        self.assertEqual(self.post(route, {"revision": 1, "actor": "op", "report": report}, token=None)[0], 403)
        self.assertEqual(self.post(route, {"revision": 1, "actor": "op", "report": "x"})[0], 400)
        status, _, body = self.post(route, {"revision": 1, "actor": "op", "report": report})
        self.assertEqual(status, 422)
        self.assertIn("analysis run", json.loads(body)["error"]["message"])
        self.assertEqual(self.post(route, {"revision": 1, "actor": "op", "report": {**report, "outcome": "x"}})[0], 422)

        # A synthetic walkthrough accepts a reproduction record over HTTP; its level remains DEMO.
        demo = self.store.create_project(title="Demo", domain="energy_data", question="Q?", actor="op",
                                         request_id="demo")
        for stage in ("literature", "hypothesis", "data"):
            demo = workflow.submit(self.store, demo["id"], demo["revision"], f"s-{stage}", "op",
                                   workflow.EXAMPLE_INPUTS[stage])
            demo = workflow.decide(self.store, demo["id"], demo["revision"], f"d-{stage}", "op", "accepted", "ok")
        demo = workflow.fixture(self.store, demo["id"], demo["revision"], "fixture", "op")
        run_id = self.store.records(demo["id"])[-1]["id"]
        status, _, body = self.post(f"/api/v1/projects/{demo['id']}/reproductions", {
            "revision": demo["revision"], "actor": "op", "request_id": "repro-1",
            "report": {**report, "analysis_record_id": run_id}})
        self.assertEqual(status, 201)
        stale = self.post(f"/api/v1/projects/{demo['id']}/reproductions", {
            "revision": demo["revision"], "actor": "op", "report": {**report, "analysis_record_id": run_id}})
        self.assertEqual(stale[0], 409)
        wb = json.loads(self.request(f"/api/v1/projects/{demo['id']}/workbench")[2])
        self.assertEqual(wb["evidence"]["level"], "DEMO")
        self.assertEqual(wb["reproductions"][0]["analysis_record_id"], run_id)
        self.assertEqual(wb["claims"], [])
        self.assertEqual(wb["reserved_evaluations"], [])
        self.assertIsNone(wb["reserved_evaluation_action"])
        self.assertIn("G1–G7", wb["export"]["reason"])

        hydro = json.loads(self.request(f"/api/v1/projects/{pid}/workbench")[2])
        self.assertFalse(hydro["reserved_evaluation_action"]["eligible"])
        analyze = f"/api/v1/projects/{pid}/analyze"
        for body, code in (({"method": "camels-eval-reserved"}, 400),
                           ({"method": "camels-eval-reserved", "confirm_reserved_once": "true"}, 400),
                           ({"method": "camels-eval-reserved", "confirm_reserved_once": True,
                             "reserved_sha256": 7}, 400),
                           ({"method": "camels-eval-reserved", "confirm_reserved_once": True}, 422),
                           ({"method": "unknown"}, 400)):
            with self.subTest(body=body):
                self.assertEqual(self.post(analyze, {"revision": 1, "actor": "op", **body})[0], code)
        self.assertEqual(len(self.store.records(pid)), 1)

    def test_discovery_enriched_triage_and_accept_via_api(self):
        res = json.loads(self.request("/api/v1/discovery?enriched=1&q=%EC%9C%A0%EC%97%AD")[2])
        self.assertGreaterEqual(len(res["items"]), 1)
        cand = res["items"][0]
        self.assertEqual(cand["id"], "korean-streamflow")
        self.assertEqual(cand["triage_status"], "unreviewed")

        # Defer first
        t_status, _, _ = self.post(
            f"/api/v1/discovery/{cand['id']}/triage",
            {
                "decision": "deferred",
                "actor": "investigator",
                "reason": "Need to verify gauge coverage first",
                "sha256": cand["sha256"],
                "triage_revision": 0,
            },
        )
        self.assertEqual(t_status, 200)

        # Accept at triage_revision=1
        a_status, _, a_raw = self.post(
            f"/api/v1/discovery/{cand['id']}/accept",
            {
                "actor": "investigator",
                "reason": "Ready for local pilot study",
                "sha256": cand["sha256"],
                "triage_revision": 1,
                "checks": {
                    "source": "Verified Zenodo 21930882",
                    "novelty": "Scoped as local baseline check",
                    "data_rights": "CC BY 4.0 checked",
                    "validation": "Paired MAE on held-out window",
                },
            },
        )
        self.assertEqual(a_status, 201)
        created = json.loads(a_raw)
        self.assertEqual(created["domain"], "hydrology")

        after = json.loads(self.request("/api/v1/discovery?enriched=1&domain=hydrology")[2])["items"][0]
        self.assertEqual(after["triage_status"], "accepted")
        self.assertEqual(after["triage_revision"], 2)
        self.assertIn(created["id"], after["linked_project_ids"])

    def test_reservations_stale_receipts_and_unknown_fees(self):
        pid = self.project("Call accounting")["id"]
        suggest(self.store, pid, 1, "mock-skip", "operator", "methodologist") if False else None

        def append(revision, kind, payload):
            self.store.mutate(
                pid,
                revision,
                f"write-{revision}",
                "record",
                payload,
                lambda *_: ({}, [{"kind": kind, "payload": payload}]),
            )

        append(
            1,
            "provider_run",
            {"role": "writer", "status": "succeeded", "request_id": "paid", "actual_cost_usd": 0, "inputs": []},
        )
        wb1 = json.loads(self.request(f"/api/v1/projects/{pid}/workbench")[2])
        self.assertTrue(wb1["accounting"]["cost_known"])
        self.assertEqual(wb1["accounting"]["total_cost_usd"], 0)

        append(
            2,
            "provider_reservation",
            {"role": "writer", "status": "reserved", "request_id": "pending", "provider": "llama.cpp", "inputs": []},
        )
        wb2 = json.loads(self.request(f"/api/v1/projects/{pid}/workbench")[2])
        self.assertFalse(wb2["accounting"]["cost_known"])
        self.assertIsNone(wb2["accounting"]["total_cost_usd"])
        self.assertEqual(wb2["accounting"]["outstanding_reservations"], 1)

        reservation_id = self.store.records(pid)[-1]["id"]
        workflow.revise(self.store, pid, 3, "revise-during-call", "operator", "literature", "Update study")
        self.store.finish_provider_run(
            pid,
            reservation_id,
            {
                "status": "succeeded",
                "output": {"suggestion": "Obsolete advice"},
                "input_tokens": 15,
                "output_tokens": 8,
                "finished_at": "2026-11-28T01:00:00+00:00",
                "duration_ms": 45,
                "error_code": None,
                "system_fingerprint": None,
            },
        )
        wb3 = json.loads(self.request(f"/api/v1/projects/{pid}/workbench")[2])
        self.assertEqual(wb3["records"][-1]["standing"], "stale_discarded")
        self.assertIsNone(wb3["records"][-1]["payload"]["output"])

    def test_api_pagination_and_errors(self):
        a = self.project("A")
        b = self.project("B", "another")
        first = json.loads(self.request("/api/v1/projects?limit=1")[2])
        other = json.loads(self.request("/api/v1/projects?limit=1&cursor=" + first["nextCursor"])[2])
        self.assertIsNone(other["nextCursor"])
        self.assertEqual({a["id"], b["id"]}, {first["items"][0]["id"], other["items"][0]["id"]})

        for path in (
            "/api/v1/projects?limit=1000",
            "/api/v1/projects?cursor=unknown",
            "/api/v1/discovery?domain=unsupported",
            "/api/v1/workspace?unknown=1",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.request(path)[0], 400)

        self.assertEqual(self.request("/api/v1/projects/missing")[0], 404)
        self.assertEqual(self.request("/../../.env")[0], 404)

        with patch.object(self.store, "projects", side_effect=sqlite3.OperationalError("private path sentinel")):
            status, _, body = self.request("/api/v1/projects")
            self.assertEqual(status, 503)
            self.assertIn("request_id", body)
            self.assertNotIn("sentinel", body)

    def test_loopback_http(self):
        try:
            server = ThreadingHTTPServer(
                ("127.0.0.1", 0),
                partial(LabHandler, store=self.store, csrf_token=self.TOKEN),
            )
        except PermissionError:
            self.skipTest("sandbox prohibits creating a loopback TCP socket")
        self.addCleanup(server.server_close)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 3)
        self.addCleanup(server.shutdown)
        conn = HTTPConnection("127.0.0.1", server.server_port, timeout=3)
        self.addCleanup(conn.close)
        conn.request("GET", "/api/v1/health")
        response = conn.getresponse()
        self.assertEqual(response.status, 200)
        self.assertEqual(json.load(response)["mode"], "local")


    # ---- S3: domains, arXiv papers, synthesis, provider settings and evaluation ----------------

    WORLD_MODELS = {"id": "world_models", "label_en": "World Models & JEPA", "label_ko": "AI 월드 모델 (JEPA)",
                    "description": "Latent predictive architectures on public benchmarks.",
                    "default_query": "JEPA OR world model predictive architecture LeCun",
                    "arxiv_categories": ["cs.AI", "cs.LG", "cs.CV"]}

    def register_world_models(self):
        body = {**self.WORLD_MODELS, "actor": "operator", "rationale": "Reviewed benign ML scope.",
                "safety_attestation": True, "request_id": "domain-world-models"}
        return self.post("/api/v1/domains", body)

    def test_domain_registry_endpoints(self):
        status, _, raw = self.request("/api/v1/domains")
        registry = json.loads(raw)
        self.assertEqual(status, 200)
        self.assertEqual(len(registry["builtin"]), 5)
        self.assertEqual(registry["custom"], [])
        self.assertIn("world_models", [item["id"] for item in registry["presets"]])

        self.assertEqual(self.post("/api/v1/domains", {**self.WORLD_MODELS, "actor": "o", "rationale": "r",
                                                       "safety_attestation": True}, token=None)[0], 403)
        missing = self.post("/api/v1/domains", {**self.WORLD_MODELS, "actor": "o", "rationale": "r"})
        self.assertEqual(missing[0], 422)
        hazardous = self.post("/api/v1/domains", {**self.WORLD_MODELS, "id": "pathogen_design", "actor": "o",
                                                  "rationale": "r", "safety_attestation": True})
        self.assertEqual(hazardous[0], 422)
        self.assertIn("out of scope", hazardous[2])

        self.assertEqual(self.post("/api/v1/domains", {**self.WORLD_MODELS, "actor": "o", "rationale": "r",
                                                       "safety_attestation": True, "unexpected": 1})[0], 400)
        status, _, raw = self.register_world_models()
        created = json.loads(raw)
        self.assertEqual((status, created["id"], created["revision"], created["kind"]), (201, "world_models", 1, "custom"))
        self.assertEqual(self.register_world_models()[0], 201)
        lab = json.loads(self.request("/api/v1/lab")[2])
        self.assertIn("world_models", lab["domains"])
        self.assertEqual(lab["domain_registry"]["custom"][0]["id"], "world_models")
        self.assertEqual(json.loads(self.request("/api/v1/discovery?domain=world_models")[2])["items"], [])
        self.assertEqual(json.loads(self.request("/api/v1/discovery?domain=world_models&enriched=1")[2])["items"], [])
        self.assertEqual(json.loads(self.request("/api/v1/metadata/world_models")[2])["status"], "empty")
        project = self.post("/api/v1/projects", {"title": "JEPA", "domain": "world_models", "actor": "o",
                                                 "question": "Does it transfer?", "request_id": "p"})
        self.assertEqual(project[0], 201)
        # Registering without rationale is allowed (optional local memo).
        ms_preset = {k: v for k, v in next(p for p in registry["presets"] if p["id"] == "materials_science").items()
                     if k not in ("kind", "registered")}
        ms_status, _, ms_raw = self.post("/api/v1/domains", {
            **ms_preset, "actor": "operator", "safety_attestation": True, "request_id": "domain-ms-no-note",
        })
        self.assertEqual((ms_status, json.loads(ms_raw)["rationale"]), (201, ""))

    def test_paper_search_synthesis_triage_and_accept_endpoints(self):
        self.register_world_models()
        self.assertEqual(json.loads(self.request("/api/v1/papers")[2]), {"items": []})
        self.assertEqual(self.request("/api/v1/papers?domain=unknown_domain")[0], 400)
        with patch.object(arxiv, "https_transport", return_value=atom_feed()) as transport:
            status, _, raw = self.post("/api/v1/papers/search", {"domain": "world_models",
                                                                 "query": "JEPA world model", "max_results": 5})
            self.assertEqual(status, 200)
            snapshot = json.loads(raw)
            self.assertEqual(self.post("/api/v1/papers/search", {"domain": "world_models"})[0], 409)
        transport.assert_called_once()
        self.assertEqual((snapshot["paper_count"], snapshot["query"]), (3, "JEPA world model"))
        self.assertEqual(self.post("/api/v1/papers/search", {"domain": "world_models", "max_results": "5"})[0], 400)
        listed = json.loads(self.request("/api/v1/papers?domain=world_models&limit=5")[2])["items"]
        self.assertEqual([item["snapshot_id"] for item in listed], [snapshot["snapshot_id"]])
        one = json.loads(self.request(f"/api/v1/papers/{snapshot['snapshot_id']}")[2])
        self.assertEqual(one["papers"], snapshot["papers"])
        self.assertEqual(self.request("/api/v1/papers/arxiv-0000000000000000")[0], 404)

        body = {"domain": "world_models", "snapshot_id": snapshot["snapshot_id"], "actor": "operator",
                "arxiv_ids": ["2401.00002", "2401.00003"], "focus": "Compare latent objectives", "request_id": "s1"}
        status, _, raw = self.post("/api/v1/discovery/synthesize", body)
        run = json.loads(raw)
        self.assertEqual((status, run["status"], run["provider"]), (200, "succeeded", "mock"))
        self.assertEqual(self.post("/api/v1/discovery/synthesize", {**body, "focus": "Other"})[0], 409)
        self.assertEqual(self.post("/api/v1/discovery/synthesize", {**body, "request_id": "s2",
                                                                    "arxiv_ids": ["2401.99999"]})[0], 422)
        listing = json.loads(self.request("/api/v1/discovery/synthesized?domain=world_models")[2])
        self.assertEqual(len(listing["items"]), len(run["proposals"]))
        self.assertEqual(listing["runs"][0]["request_id"], "s1")
        candidate = listing["items"][0]
        self.assertEqual(json.loads(self.request(f"/api/v1/discovery/synthesized/{candidate['id']}")[2])["id"],
                         candidate["id"])

        triage = self.post(f"/api/v1/discovery/synthesized/{candidate['id']}/triage",
                           {"actor": "o", "reason": "Read first", "decision": "deferred",
                            "sha256": candidate["sha256"], "triage_revision": 0})
        self.assertEqual(triage[0], 200)
        checks = dict.fromkeys(("source", "novelty", "data_rights", "validation"), "Checked.")
        accept = {"actor": "o", "reason": "Verified", "sha256": candidate["sha256"], "triage_revision": 0,
                  "checks": checks}
        self.assertEqual(self.post(f"/api/v1/discovery/synthesized/{candidate['id']}/accept", accept)[0], 409)
        status, _, raw = self.post(f"/api/v1/discovery/synthesized/{candidate['id']}/accept",
                                   {**accept, "triage_revision": 1})
        project = json.loads(raw)
        self.assertEqual((status, project["origin"]["kind"], project["stage"]), (201, "synthesized_candidate", "literature"))

    def test_provider_settings_and_evaluation_endpoints(self):
        config = json.loads(self.request("/api/v1/settings/provider")[2])
        self.assertEqual((config["max_project_calls"], config["api_key_present"]), (12, False))
        self.assertEqual(self.post("/api/v1/settings/provider", {"actor": "o", "api_key": "sk-secret"})[0], 400)
        for bad_key in ("apiKey", "API_KEY", "openai_api_key", "auth_header", "unknown_field"):
            with self.subTest(bad_key=bad_key):
                self.assertEqual(self.post("/api/v1/settings/provider", {"actor": "o", bad_key: "sk-x"})[0], 400)
        self.assertEqual(self.post("/api/v1/settings/provider", {"actor": "o", "endpoint_url": "http://evil.example:80"})[0], 422)
        self.assertEqual(self.post("/api/v1/settings/provider", {"actor": "o", "max_project_calls": 1000})[0], 422)
        status, _, raw = self.post("/api/v1/settings/provider", {
            "actor": "o", "endpoint_url": "http://localhost:11434", "default_model": "llama3.2",
            "max_project_calls": 40, "api_key_env": "OAL_PROVIDER_API_KEY", "expected_revision": 0})
        saved = json.loads(raw)
        self.assertEqual((status, saved["revision"], saved["endpoint_url"], saved["max_project_calls"]),
                         (200, 1, "http://localhost:11434", 40))
        self.assertEqual(self.post("/api/v1/settings/provider", {"actor": "o", "max_role_calls": 9,
                                                                 "expected_revision": 0})[0], 409)
        self.assertEqual(json.loads(self.request("/api/v1/lab")[2])["quotas"]["max_project_calls"], 40)
        status, _, raw = self.post("/api/v1/evaluation/run", {})
        report = json.loads(raw)
        self.assertEqual((status, report["all_passed"], report["passed"]), (200, True, report["total"]))
        self.assertEqual(self.post("/api/v1/evaluation/run", {}, token=None)[0], 403)
