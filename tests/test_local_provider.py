import hashlib
import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from email.message import Message
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest.mock import MagicMock, patch

from packages.discovery import candidates
from packages.providers import local, suggest
from packages.providers.adapters import ROLES
from packages.research_core.store import Conflict, LabError, Store
from packages.research_core.workflow import EXAMPLE_INPUTS, decide, revise, submit


def response(model="test-alias", *, usage=None):
    return {
        "model": model, "choices": [{"finish_reason": "stop", "message": {
            "role": "assistant", "content": json.dumps({"suggestion": "Check the validation protocol."}),
        }}], "usage": usage, "system_fingerprint": "b-example",
    }


class LocalAdapterTests(unittest.TestCase):
    def setUp(self):
        self.candidate = candidates()[0]
        self.origin = {"kind": "offline_candidate", "reviewer": "private reviewer",
                       "candidate": {**self.candidate, "question": "Unpublished question must stay private."}}

    def test_construct_request_only_from_exact_released_public_fields(self):
        wire = local.build_request(self.origin, "test-alias", ROLES["methodologist"])
        encoded = local.encode_request(wire).decode()
        self.assertIn(self.candidate["question"], encoded)
        self.assertNotIn("Unpublished", encoded)
        self.assertNotIn("private reviewer", encoded)
        generic = local.build_request({"private_text": "sensitive"}, "test-alias", ROLES["writer"])
        self.assertNotIn("sensitive", local.encode_request(generic).decode())
        self.origin["candidate"]["sha256"] = "a" * 64
        with self.assertRaises(LabError):
            local.build_request(self.origin, "test-alias", ROLES["writer"])
        for alias in ["invalid:11434", "/local/model", "http://other.example"]:
            with self.assertRaises(LabError):
                local.build_request(None, alias, ROLES["writer"])

    def test_fixed_post_no_redirects_credentials_or_ambient_proxy(self):
        body = local.build_request(None, "test-alias", ROLES["writer"])
        header = Message()
        header["Content-Type"] = "application/json"
        ok = MagicMock(status=200, headers=header)
        ok.read.return_value = json.dumps(response()).encode()
        ok.__enter__.return_value = ok
        with patch.dict("os.environ", {"http_proxy": "http://proxy.example"}), patch.object(
                local.http.client, "HTTPConnection") as constructor:
            connection = constructor.return_value
            connection.getresponse.return_value = ok
            self.assertIsNone(local.complete(body).input_tokens)
            constructor.assert_called_once_with("127.0.0.1", 8080, timeout=local.TIME_LIMIT)
            args = connection.request.call_args.args
            self.assertEqual(args[:2], ("POST", "/v1/chat/completions"))
            self.assertEqual(args[3], {"Content-Type": "application/json"})
            self.assertFalse(json.loads(args[2])["stream"])
            self.assertNotIn("tools", json.loads(args[2]))
            ok.status = 302
            with self.assertRaisesRegex(local.LocalInferenceError, "local_http_error"):
                local.complete(body)
            ok.status = 200
            ok.read.return_value = b"x" * (local.RESPONSE_BYTES + 1)
            with self.assertRaisesRegex(local.LocalInferenceError, "response_too_large"):
                local.complete(body)
            self.assertEqual(connection.request.call_count, 3)

    def test_rejects_wrong_model_truncation_tool_calls_and_bad_usage(self):
        body = local.build_request(None, "test-alias", ROLES["writer"])
        wrong_model = response("different")
        tool = response()
        tool["choices"][0]["message"]["tool_calls"] = ["anything"]
        truncated = response()
        truncated["choices"][0]["finish_reason"] = "length"
        for case in [wrong_model, tool, truncated, response(usage={"prompt_tokens": True})]:
            with self.subTest(case=case), patch.object(local, "exchange", return_value=json.dumps(case).encode()):
                with self.assertRaisesRegex(local.LocalInferenceError, "invalid_response"):
                    local.complete(body)


class LocalJournalTests(unittest.TestCase):
    def setUp(self):
        private = TemporaryDirectory()
        self.addCleanup(private.cleanup)
        self.store = Store(Path(private.name))
        self.actor = "private human"
        p = self.store.create_project(title="Private project", domain="energy_data", question="Private question",
                                      actor=self.actor, request_id="create")
        self.pid = p["id"]
        ledger = {**EXAMPLE_INPUTS["literature"], "limitations": "Never send this private ledger to the model."}
        submit(self.store, self.pid, 1, "submit", self.actor, ledger)
        decide(self.store, self.pid, 2, "accept", self.actor, "accepted", "Private local review.")

    def run_model(self, revision=3, key="call", **kwargs):
        return suggest(self.store, self.pid, revision, key, self.actor, "methodologist",
                       local_model="test-alias", **kwargs)

    def history(self):
        return [r for r in self.store.records(self.pid) if r["kind"].startswith("provider_")]

    def test_journal_reservation_before_call_and_exact_replay(self):
        def reply(sent):
            records = self.history()
            self.assertEqual([r["kind"] for r in records], ["provider_reservation"])
            self.assertEqual(records[0]["payload"]["outbound_sha256"], hashlib.sha256(sent).hexdigest())
            for private in [self.pid, self.actor, "Private question", "private ledger",
                            records[0]["payload"]["inputs"][0]["id"]]:
                self.assertNotIn(private.encode(), sent)
            return json.dumps(response(usage={"prompt_tokens": 37, "completion_tokens": 15})).encode()

        with patch.object(local, "exchange", side_effect=reply) as transport:
            project = self.run_model()
            self.assertEqual(self.run_model(), project)
            transport.assert_called_once()
        reservation, receipt = self.history()
        result = receipt["payload"]
        self.assertEqual(result["status"], "succeeded")
        self.assertEqual(result["reservation_id"], reservation["id"])
        self.assertEqual(receipt["revision"], reservation["revision"])
        self.assertEqual(result["input_tokens"], 37)
        self.assertEqual(result["output_tokens"], 15)
        self.assertIsNone(result["actual_cost_usd"])
        self.assertEqual(self.store.project(self.pid), project)

    def test_concurrent_duplicate_and_stale_response_no_double_inference(self):
        started, release = Event(), Event()

        def slow_reply(_):
            started.set()
            release.wait(5)
            return json.dumps(response()).encode()

        with patch.object(local, "exchange", side_effect=slow_reply) as transport, ThreadPoolExecutor(2) as pool:
            first = pool.submit(self.run_model)
            try:
                self.assertTrue(started.wait(4))
                self.assertEqual(self.run_model()["revision"], 4)
                with self.assertRaisesRegex(LabError, "still active"):
                    self.run_model(4, "other")
                revised = revise(self.store, self.pid, 4, "rework", self.actor, "literature", "Recheck scope.")
            finally:
                release.set()
            self.assertEqual(first.result()["revision"], 4)
            transport.assert_called_once()
        self.assertEqual(self.store.project(self.pid), revised)
        receipt = self.history()[-1]
        self.assertEqual(receipt["revision"], 5)
        self.assertEqual(receipt["payload"]["status"], "stale")
        self.assertIsNone(receipt["payload"]["output"])

    def test_interruption_after_dispatch_is_not_replayed(self):
        with patch.object(local, "exchange", side_effect=KeyboardInterrupt()) as transport:
            with self.assertRaises(KeyboardInterrupt):
                self.run_model()
            self.run_model()
            transport.assert_called_once()
        reservation, = self.history()
        with self.assertRaises(LabError):
            self.run_model(4, "again", retry_of=reservation["id"])
        with patch("packages.providers.datetime", wraps=datetime) as clock:
            clock.now.return_value = datetime.now(UTC) + timedelta(minutes=3)
            with patch.object(local, "exchange", return_value=json.dumps(response()).encode()):
                self.run_model(4, "explicit-retry", retry_of=reservation["id"])
        self.assertEqual(self.history()[-1]["payload"]["retry_of"], reservation["id"])

    def test_failure_charged_to_shared_budget_and_no_implicit_retry(self):
        with patch.object(local, "exchange", side_effect=local.LocalInferenceError("local_transport_error")):
            self.run_model()
        failure = self.history()[-1]
        self.assertEqual(failure["payload"]["status"], "failed")
        with self.assertRaises(Conflict):
            self.run_model(3, "new-id")
        with self.assertRaises(LabError):
            self.run_model(4, "new-id")
        suggest(self.store, self.pid, 4, "explicit-fallback", self.actor, "methodologist", retry_of=failure["id"])
        # Both attempts are charged against the per-role budget (set to two here; the default is larger).
        with patch("packages.providers.MAX_ROLE_CALLS", 2), self.assertRaisesRegex(LabError, "budget"):
            self.run_model(5, "over-budget")

    def test_missing_cross_project_reservation_cannot_append_receipt(self):
        with self.assertRaises(LabError):
            self.store.finish_provider_run(self.pid, "invalid", {})
        self.assertEqual(self.history(), [])
