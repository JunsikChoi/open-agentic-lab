import json
import os
import sqlite3
import unittest
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlsplit

from packages.discovery import arxiv, synthesis
from packages.discovery.arxiv import ArxivFailure, ArxivLookup, build_search_query, normalize_id, parse_feed
from packages.evaluation.harness import INJECTION, ScriptedExchange, atom_feed, chat_reply, proposal
from packages.providers import LocalInferenceError, settings
from packages.research_core import domains
from packages.research_core.store import Conflict, LabError, Missing, Store
from packages.research_core.workbench import project_workbench

CHECKS = dict.fromkeys(("source", "novelty", "data_rights", "validation"), "Checked for this software test.")


class Clock:
    def __init__(self, now=1_800_000_000):
        self.now = now

    def __call__(self):
        return self.now


class LiveNetworkGuard(unittest.TestCase):
    """Any accidental live connection fails loudly instead of reaching arXiv or a model server."""

    def setUp(self):
        for target in ("http.client.HTTPSConnection", "http.client.HTTPConnection"):
            guard = patch(target, side_effect=AssertionError("live network call attempted"))
            guard.start()
            self.addCleanup(guard.stop)
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Store(Path(folder.name))
        self.clock = Clock()
        self.calls = []

    def transport(self, body=None):
        def send(path):
            self.calls.append(path)
            if isinstance(body, Exception):
                raise body
            return atom_feed() if body is None else body
        return send

    def lookup(self, body=None, cooldown=10):
        return ArxivLookup(self.store, transport=self.transport(body), clock=self.clock, cooldown_seconds=cooldown)


class QueryAndParsingTests(unittest.TestCase):
    def test_query_translation(self):
        self.assertEqual(build_search_query("JEPA OR world model predictive architecture LeCun", ["cs.AI", "cs.LG"]),
                         "(cat:cs.AI OR cat:cs.LG) AND (all:JEPA OR (all:world AND all:model AND all:predictive "
                         "AND all:architecture AND all:LeCun))")
        self.assertEqual(build_search_query('"world model" ANDNOT robotics', []),
                         'all:"world model" ANDNOT all:robotics')
        self.assertEqual(build_search_query("streamflow", ["physics.geo-ph"]), "cat:physics.geo-ph AND all:streamflow")
        self.assertEqual(build_search_query("a:b (c) <d>", []), "all:ab AND all:c AND all:d")
        with self.assertRaises(LabError):
            build_search_query("OR AND ()", [])

    def test_identifiers(self):
        self.assertEqual(normalize_id("arXiv:2301.08243v3"), ("2301.08243", "v3"))
        self.assertEqual(normalize_id("2301.08243"), ("2301.08243", None))
        self.assertEqual(normalize_id("hep-th/9901001v1"), ("hep-th/9901001", "v1"))
        self.assertEqual(normalize_id("math.GT/0309136v2"), ("math.GT/0309136", "v2"))
        self.assertEqual(normalize_id("MATH.gt/0309136"), ("math.GT/0309136", None))
        for value in ("9999", "https://evil.example/2301.08243", "2301.08243; DROP", 12, None, "x" * 100):
            self.assertIsNone(normalize_id(value))

    def test_feed_is_normalized(self):
        papers, total, skipped = parse_feed(atom_feed(), 10)
        self.assertEqual((len(papers), total, skipped), (3, 3, 0))
        first = papers[0]
        self.assertEqual(set(first), {"arxiv_id", "version", "title", "authors", "author_count", "published",
                                      "updated", "summary", "categories", "url", "pdf_url"})
        self.assertEqual((first["arxiv_id"], first["version"], first["published"]), ("2401.00001", "v1", "2024-01-02"))
        self.assertEqual(first["url"], "https://arxiv.org/abs/2401.00001v1")
        self.assertEqual(first["pdf_url"], "https://arxiv.org/pdf/2401.00001v1")
        self.assertEqual(first["categories"], ["cs.LG"])
        self.assertEqual(first["summary"], INJECTION)

    def test_hostile_or_malformed_xml_fails_closed(self):
        xxe = (b'<?xml version="1.0"?><!DOCTYPE feed [<!ENTITY x SYSTEM "file:///etc/passwd">]>'
               b'<feed xmlns="http://www.w3.org/2005/Atom"><title>&x;</title></feed>')
        laughs = b'<!ENTITY lol "lol"><feed xmlns="http://www.w3.org/2005/Atom"/>'
        utf16 = '<?xml version="1.0" encoding="UTF-16"?><!DOCTYPE x><feed/>'.encode("utf-16")
        error = (b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/api/errors#bad</id>'
                 b"<title>Error</title></entry></feed>")
        cases = {xxe: "forbidden_xml", laughs: "forbidden_xml", utf16: "invalid_response",
                 b"<feed>": "invalid_response", b"<other/>": "invalid_response", error: "api_error",
                 b"x" * (arxiv.MAX_BYTES + 1): "response_too_large"}
        for body, code in cases.items():
            with self.subTest(code=code), self.assertRaisesRegex(ArxivFailure, code):
                parse_feed(body, 10)
        with self.assertRaisesRegex(ArxivFailure, "invalid_response"):
            parse_feed(atom_feed(), 2)
        bad_ids = atom_feed().replace(b"http://arxiv.org/abs/", b"https://evil.example/")
        with self.assertRaisesRegex(ArxivFailure, "no_usable_records"):
            parse_feed(bad_ids, 10)


class HttpsTransportTests(unittest.TestCase):
    def response(self, status=200, body=b"", headers=None):
        reply = MagicMock()
        reply.__enter__.return_value = reply
        reply.status = status
        reply.getheader.side_effect = lambda key, default=None: (headers or {}).get(key, default)
        reply.read1.side_effect = BytesIO(body).read1
        client = MagicMock()
        client.getresponse.return_value = reply
        return client

    def test_direct_bounded_get(self):
        client = self.response(body=atom_feed())
        with patch.object(arxiv.http.client, "HTTPSConnection", return_value=client) as tls:
            self.assertEqual(arxiv.https_transport("/api/query?x=1"), atom_feed())
        tls.assert_called_once_with("export.arxiv.org", timeout=10)
        method, path = client.request.call_args.args
        self.assertEqual((method, path), ("GET", "/api/query?x=1"))
        self.assertNotIn("Authorization", client.request.call_args.kwargs["headers"])

    def test_redirects_rate_limits_and_oversize_fail(self):
        cases = [(self.response(302, headers={"Location": "https://evil.example"}), "redirect_refused"),
                 (self.response(429, headers={"Retry-After": "900"}), "rate_limited"),
                 (self.response(500), "http_500"),
                 (self.response(headers={"Content-Length": str(arxiv.MAX_BYTES + 1)}), "response_too_large"),
                 (self.response(body=b"x" * (arxiv.MAX_BYTES + 10)), "response_too_large"),
                 (self.response(headers={"Content-Encoding": "gzip"}), "invalid_response")]
        for client, code in cases:
            with self.subTest(code=code), patch.object(arxiv.http.client, "HTTPSConnection", return_value=client):
                with self.assertRaisesRegex(ArxivFailure, code) as caught:
                    arxiv.https_transport("/api/query")
                if code == "rate_limited":
                    self.assertEqual(caught.exception.delay, 900)


class ArxivCacheTests(LiveNetworkGuard):
    def test_search_persists_immutable_private_snapshot(self):
        snapshot = self.lookup().search("energy_data", "building load forecasting", max_results=5)
        params = parse_qs(urlsplit(self.calls[0]).query)
        self.assertEqual(urlsplit(self.calls[0]).path, "/api/query")
        self.assertEqual(params["max_results"], ["5"])
        self.assertIn("cat:eess.SY", params["search_query"][0])
        self.assertEqual((snapshot["status"], snapshot["paper_count"], snapshot["domain"]), ("ok", 3, "energy_data"))
        self.assertEqual(snapshot["verification"], "unverified_metadata")
        self.assertRegex(snapshot["snapshot_id"], r"arxiv-[0-9a-f]{16}")
        path = self.store.directory / "arxiv-v1.sqlite3"
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        with sqlite3.connect(path) as conn:
            for statement in ("UPDATE snapshots SET query='x'", "DELETE FROM snapshots"):
                with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                    conn.execute(statement)
        self.assertEqual(self.lookup().snapshot(snapshot["snapshot_id"]), {
            k: v for k, v in snapshot.items() if k != "next_fetch_at"})

    def test_reading_never_fetches_and_missing_is_reported(self):
        reader = ArxivLookup(self.store, transport=self.transport(AssertionError("network")))
        self.assertEqual(reader.snapshots(), [])
        self.assertFalse((self.store.directory / "arxiv-v1.sqlite3").exists())
        with self.assertRaises(Missing):
            reader.snapshot("arxiv-0000000000000000")
        with self.assertRaises(Missing):
            reader.snapshot("../../etc/passwd")
        self.lookup().search("energy_data")
        self.assertEqual(len(reader.snapshots("energy_data")), 1)
        self.assertEqual(reader.snapshots("hydrology"), [])
        self.assertEqual(len(self.calls), 1)

    def test_polite_cooldown_and_failures_are_recorded(self):
        lookup = self.lookup(body=OSError("secret host detail"))
        failed = lookup.search("energy_data")
        self.assertEqual((failed["status"], failed["error"], failed["papers"]), ("failed", "network_error", []))
        with self.assertRaisesRegex(Conflict, "cooling down"):
            self.lookup().search("energy_data")
        self.clock.now += 10
        ok = self.lookup().search("energy_data")
        self.assertEqual(ok["status"], "ok")
        history = self.lookup().snapshots()
        self.assertEqual([item["status"] for item in history], ["ok", "failed"])
        self.assertNotIn("secret", json.dumps(history))
        self.clock.now += 10
        limited = self.lookup(body=ArxivFailure("rate_limited", 600)).search("energy_data")
        self.assertEqual(limited["error"], "rate_limited")
        self.clock.now += 100
        with self.assertRaises(Conflict):
            self.lookup().search("energy_data")

    def test_input_validation_and_custom_domain_defaults(self):
        lookup = self.lookup(cooldown=0)
        for kwargs in ({"max_results": 0}, {"max_results": 26}, {"max_results": True}, {"sort": "random"},
                       {"categories": ["bad category"]}):
            with self.subTest(kwargs=kwargs), self.assertRaises(LabError):
                lookup.search("energy_data", **kwargs)
        with self.assertRaisesRegex(LabError, "out of scope"):
            lookup.search("energy_data", "pathogen gain-of-function")
        with self.assertRaises(LabError):
            lookup.search("world_models")
        self.assertEqual(self.calls, [])
        preset = dict(domains.DOMAIN_PRESETS[0])
        domains.register(self.store, preset, actor="A", rationale="Reviewed.", safety_attestation=True,
                         request_id="preset")
        snapshot = lookup.search("world_models")
        self.assertEqual(snapshot["query"], preset["default_query"])
        self.assertEqual(snapshot["categories"], ["cs.AI", "cs.LG", "cs.CV"])
        unrestricted = lookup.search("world_models", "V-JEPA video", categories=[])
        self.assertEqual(unrestricted["search_query"], "all:V-JEPA AND all:video")


class SynthesisTests(LiveNetworkGuard):
    def setUp(self):
        super().setUp()
        self.snapshot = self.lookup().search("energy_data")

    def run_synthesis(self, request_id="synth", **options):
        options.setdefault("provider", "mock")
        return synthesis.synthesize(self.store, domain="energy_data", snapshot_id=self.snapshot["snapshot_id"],
                                    actor="Investigator", request_id=request_id, **options)

    def test_mock_synthesis_is_grounded_persisted_and_replayed(self):
        run = self.run_synthesis(focus="Held-out evaluation of published benchmarks")
        self.assertEqual((run["status"], run["provider"], run["model"]), ("succeeded", "mock", "mock-synthesis"))
        self.assertEqual(len(run["proposals"]), 3)
        candidate = run["proposals"][0]
        self.assertRegex(candidate["id"], r"synth-[0-9a-f]{12}")
        self.assertEqual((candidate["evidence_class"], candidate["origin_kind"]),
                         ("model_suggestion", "llm_synthesized_candidate"))
        self.assertEqual(candidate["snapshot_sha256"], self.snapshot["sha256"])
        self.assertEqual(candidate["score"], 4 * sum(candidate["suggested_criteria"].values()))
        self.assertEqual({p["arxiv_id"] for p in candidate["source_papers"]}, set(candidate["cited_arxiv_ids"]))
        self.assertEqual(run["usage"], {"input_tokens": None, "output_tokens": None, "cost_usd": 0})
        with patch.object(synthesis, "mock_reply", side_effect=AssertionError("re-invoked")):
            self.assertEqual(self.run_synthesis(focus="Held-out evaluation of published benchmarks"), run)
        with self.assertRaises(Conflict):
            self.run_synthesis(focus="Different focus")
        listed = synthesis.candidates(self.store, "energy_data")
        self.assertEqual({item["id"] for item in listed}, set(run["candidate_ids"]))
        self.assertEqual(listed[0]["triage_status"], "unreviewed")
        self.assertEqual(synthesis.candidates(self.store, "hydrology"), [])
        with sqlite3.connect(self.store.db_path) as conn:
            for table in ("synthesized_candidates", "synthesis_runs"):
                with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                    conn.execute(f"DELETE FROM {table}")

    def test_invalid_selection_snapshot_and_focus(self):
        with self.assertRaises(LabError):
            self.run_synthesis("subset", arxiv_ids=["2401.99999"])
        with self.assertRaises(LabError):
            self.run_synthesis("empty", arxiv_ids=[])
        with self.assertRaisesRegex(LabError, "out of scope"):
            self.run_synthesis("focus", focus="Design ransomware payloads")
        with self.assertRaises(LabError):
            synthesis.synthesize(self.store, domain="hydrology", snapshot_id=self.snapshot["snapshot_id"],
                                 actor="A", request_id="other-domain", provider="mock")
        self.clock.now += 10
        failed = self.lookup(body=OSError()).search("energy_data")
        with self.assertRaises(LabError):
            synthesis.synthesize(self.store, domain="energy_data", snapshot_id=failed["snapshot_id"], actor="A",
                                 request_id="failed-snapshot", provider="mock")
        with self.assertRaises(LabError):
            self.run_synthesis("unknown-provider", provider="remote-magic")
        with self.assertRaises(LabError):
            self.run_synthesis("no-model", provider="openai_compat")
        self.assertEqual(self.store.synthesis_runs(), [])

    def test_triage_and_acceptance_keep_model_provenance(self):
        candidate = self.run_synthesis()["proposals"][0]
        with self.assertRaises(Conflict):
            synthesis.triage(self.store, candidate["id"], "A", "Not now.", "t0", decision="deferred",
                             expected_sha256="0" * 64, expected_triage_revision=0)
        entry = synthesis.triage(self.store, candidate["id"], "A", "Read the paper first.", "t1",
                                 decision="deferred", expected_sha256=candidate["sha256"], expected_triage_revision=0)
        self.assertEqual(entry["decision"], "deferred")
        with self.assertRaises(LabError):
            synthesis.accept(self.store, candidate["id"], "A", "Go.", "a0", expected_sha256=candidate["sha256"],
                             checks={"source": "only one"}, expected_triage_revision=1)
        with self.assertRaises(Conflict):
            synthesis.accept(self.store, candidate["id"], "A", "Go.", "a1", expected_sha256=candidate["sha256"],
                             checks=CHECKS, expected_triage_revision=0)
        project = synthesis.accept(self.store, candidate["id"], "A", "Verified the source.", "a2",
                                   expected_sha256=candidate["sha256"], checks=CHECKS, expected_triage_revision=1)
        self.assertEqual((project["stage"], project["status"], project["domain"]), ("literature", "draft", "energy_data"))
        origin = project["origin"]
        self.assertEqual((origin["kind"], origin["decision"]), ("synthesized_candidate", "accepted_for_local_study"))
        self.assertEqual(origin["candidate"], candidate)
        self.assertEqual(origin["checks"], CHECKS)
        listed = next(item for item in synthesis.candidates(self.store) if item["id"] == candidate["id"])
        self.assertEqual((listed["triage_status"], listed["linked_project_ids"]), ("accepted", [project["id"]]))
        workbench = project_workbench(self.store, project["id"])
        self.assertEqual(workbench["evidence"]["level"], "L0")
        self.assertIsNone(workbench["available_role"])
        with self.assertRaises(Missing):
            synthesis.accept(self.store, "synth-000000000000", "A", "Go.", "a3", expected_sha256="0" * 64,
                             checks=CHECKS)

    def configure(self, **values):
        settings.save(self.store, {"default_model": "lab-model", **values}, actor="A",
                      request_id=f"settings-{len(values)}-{sorted(values)}")

    def test_configured_provider_receives_untrusted_papers_and_never_leaks_key(self):
        sentinel = "sk-test-SENTINEL-0123456789"
        self.configure(endpoint_url="http://localhost:11434/v1", api_key_env="OAL_TEST_PROVIDER_KEY")
        good = ScriptedExchange(chat_reply({"proposals": [proposal(["2401.00002", "2401.55555"])]}, model="lab-model"))
        failing = ScriptedExchange()

        def broken(*args):
            raise LocalInferenceError("provider_http_error")

        with patch.dict(os.environ, {"OAL_TEST_PROVIDER_KEY": sentinel}):
            run = self.run_synthesis("remote-ok", provider="openai_compat", exchange=good,
                                     focus="Compare held-out sites")
            failed = self.run_synthesis("remote-fail", provider="openai_compat", exchange=broken)
        request = good.requests[0]
        self.assertEqual((request["endpoint"], request["path"]), ("http://localhost:11434/v1", "/v1/chat/completions"))
        self.assertEqual(request["headers"]["Authorization"], f"Bearer {sentinel}")
        self.assertEqual(request["body"]["model"], "lab-model")
        self.assertNotIn("tools", request["body"])
        user = json.loads(request["body"]["messages"][1]["content"])
        self.assertEqual(user["research_focus"], "Compare held-out sites")
        self.assertEqual(run["status"], "succeeded")
        self.assertEqual(run["proposals"][0]["ungrounded_citations"], ["2401.55555"])
        self.assertEqual(run["api_key_env"], "OAL_TEST_PROVIDER_KEY")
        self.assertEqual((failed["status"], failed["error_code"]), ("failed", "provider_http_error"))
        self.assertEqual(failing.requests, [])
        for path in self.store.directory.iterdir():
            self.assertNotIn(sentinel.encode(), path.read_bytes(), path.name)
        self.assertNotIn(sentinel, json.dumps([run, failed, settings.effective(self.store)]))
        with patch.dict(os.environ, {}, clear=True):
            missing = self.run_synthesis("no-key", provider="openai_compat", exchange=good)
        self.assertEqual(missing["error_code"], "api_key_missing")

    def test_llama_provider_uses_fixed_loopback_endpoint(self):
        self.configure(endpoint_url="https://api.example.org/v1", allow_remote=True)
        exchange = ScriptedExchange(chat_reply({"proposals": [proposal(["2401.00003"])]}, model="lab-model"),
                                    chat_reply({"proposals": [proposal(["2401.00003"])]}, model="other-name"))
        run = self.run_synthesis("llama", provider="llama.cpp", model="lab-model", exchange=exchange)
        self.assertEqual(exchange.requests[0]["endpoint"], "http://127.0.0.1:8080")
        self.assertNotIn("Authorization", exchange.requests[0]["headers"])
        self.assertEqual((run["status"], run["model_mismatch"]), ("succeeded", False))
        mismatch = self.run_synthesis("llama-2", provider="llama.cpp", model="lab-model", exchange=exchange)
        self.assertEqual((mismatch["status"], mismatch["error_code"], mismatch["proposals"]),
                         ("failed", "model_mismatch", []))
        # An OpenAI-compatible server may report a different name; it is flagged, not refused.
        self.configure(endpoint_url="http://127.0.0.1:8000")
        compat = ScriptedExchange(chat_reply({"proposals": [proposal(["2401.00003"])]}, model="served-name"))
        flagged = self.run_synthesis("compat", provider="openai_compat", exchange=compat)
        self.assertEqual((flagged["status"], flagged["model_mismatch"]), ("succeeded", True))

    def test_active_reservation_blocks_duplicate_and_expired_one_is_reported(self):
        self.configure()
        observed = {}

        def slow(*args):
            with self.assertRaisesRegex(Conflict, "still running"):
                self.run_synthesis("busy", provider="openai_compat", exchange=slow)
            observed["checked"] = True
            return chat_reply({"proposals": [proposal(["2401.00002"])]}, model="lab-model")

        self.assertEqual(self.run_synthesis("busy", provider="openai_compat", exchange=slow)["status"], "succeeded")
        self.assertTrue(observed["checked"])
        past = datetime.now(UTC) - timedelta(hours=1)
        reservation = {"request_id": "orphan", "domain": "energy_data", "expires_at": past.isoformat()}
        self.assertIsNone(self.store.reserve_synthesis("orphan", "f" * 64, reservation))
        expired = self.store.reserve_synthesis("orphan", "f" * 64, reservation)
        self.assertEqual((expired["status"], expired["error_code"]), ("failed", "reservation_expired"))
        for key in ("finished_at", "duration_ms", "usage", "response_model", "model_mismatch",
                    "system_fingerprint", "proposals", "rejected", "candidate_ids"):
            self.assertIn(key, expired)
        self.assertIn("orphan", [r["request_id"] for r in self.store.synthesis_runs(domain="energy_data")])
        zombie = self.store.finish_synthesis("orphan", {**reservation, "status": "succeeded"}, [{
            "id": "synth-deadbeefcafe", "domain": "energy_data", "snapshot_id": self.snapshot["snapshot_id"],
        }])
        self.assertEqual(zombie["error_code"], "reservation_expired")
        self.assertNotIn("synth-deadbeefcafe", [c["id"] for c in self.store.synthesized_candidates("energy_data")])

    def test_lone_surrogate_citation_fails_cleanly_and_smuggled_arxiv_queries_refused(self):
        self.configure()
        hostile = ScriptedExchange(chat_reply({"proposals": [proposal(["2401.00002", "\ud800"])]}, model="lab-model"))
        run = self.run_synthesis("surrogate", provider="openai_compat", exchange=hostile)
        self.assertEqual((run["status"], run["error_code"]), ("failed", "invalid_response"))
        # Retrying the same request_id replays the finished failed run rather than wedging as still running.
        self.assertEqual(self.run_synthesis("surrogate", provider="openai_compat", exchange=hostile)["error_code"],
                         "invalid_response")
        for smuggled in ("mal!ware", "patho'gen", "mal\u200bware"):
            with self.subTest(query=smuggled), self.assertRaisesRegex(LabError, "out of scope"):
                self.lookup().search("energy_data", query=smuggled)
        self.assertEqual(arxiv._retry_delay("9999999"), arxiv.MAX_RETRY_DELAY)


if __name__ == "__main__":
    unittest.main()
