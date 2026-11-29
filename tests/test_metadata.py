import hashlib
import json
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from threading import Event
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlsplit

from packages.discovery import metadata
from packages.discovery.metadata import MetadataLookup
from packages.research_core.store import Conflict, LabError, Missing, Store


def works(*rows):
    return json.dumps({"status": "ok", "message-type": "work-list", "message": {"items": rows}}).encode()


def transport(status=200, body=b"", headers=None):
    response = MagicMock()
    response.__enter__.return_value = response
    response.status = status
    response.getheader.side_effect = (headers or {}).get
    response.read1.side_effect = BytesIO(body).read1
    client = MagicMock()
    client.getresponse.return_value = response
    return patch.object(metadata.http.client, "HTTPSConnection", return_value=client), client


class MetadataTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.store = Store(self.directory)
        self.lookup = MetadataLookup(self.store)
        self.clock = patch.object(metadata.time, "time", return_value=100000)
        self.now = self.clock.start()
        self.addCleanup(self.clock.stop)

    def test_initial_read_is_offline_and_does_not_create_cache(self):
        with patch.object(metadata, "_fetch", side_effect=AssertionError):
            self.assertEqual(self.lookup.cached("energy_data")["status"], "empty")
            with self.assertRaises(Missing):
                self.lookup.snapshot("energy_data", 1)
            for value in ["https://example.edu", "user-written research question", "unknown-domain"]:
                with self.assertRaises(LabError):
                    self.lookup.refresh(value)
            self.assertFalse((self.directory / "crossref-v1.sqlite3").exists())

    def test_fixed_public_request_is_bounded_and_normalized(self):
        rows = works({"DOI": "10.1234/EXAMPLE", "title": ["  Example title  "], "published": {"date-parts": [[2020, 2]]},
                      "abstract": "private text", "URL": "https://untrusted.invalid"},
                     {"DOI": "https://doi.org/10.1234/example", "title": ["repeat"]},
                     {"DOI": "10.2222/uncertain", "published": {"date-parts": ["invalid"]}},
                     {"DOI": "not an identifier"})
        connect, client = transport(body=rows)
        with connect as tls:
            summary = self.lookup.refresh("hydrology")
        tls.assert_called_once_with("api.crossref.org", timeout=5)
        args, kwargs = client.request.call_args
        self.assertEqual(args[0], "GET")
        path = urlsplit(args[1])
        self.assertEqual(path.path, "/works")
        self.assertEqual(parse_qs(path.query), {"query.bibliographic": [metadata.QUERIES["hydrology"]],
                                               "rows": ["5"], "select": ["DOI,title,published"]})
        self.assertEqual(set(kwargs["headers"]), {"Accept", "Accept-Encoding", "User-Agent"})
        self.assertEqual(summary["items"], [{"doi": "10.1234/example", "title": "Example title", "year": 2020},
                                            {"doi": "10.2222/uncertain", "title": None, "year": None}])
        self.assertEqual(summary["response_sha256"], hashlib.sha256(rows).hexdigest())
        self.assertEqual(summary["skipped"], 2)
        self.assertEqual(summary["novelty"], "unverified")
        self.assertEqual(summary["status"], "fresh")

    def test_reopen_stale_failure_then_retry_and_inspect_old_revision(self):
        with patch.object(metadata, "_fetch", side_effect=[works({"DOI": "10.3333/first"}), OSError("secret"),
                                                         works({"DOI": "10.3333/second"})]) as fetch:
            initial = self.lookup.refresh("energy_data")
            self.assertEqual(self.lookup.cached("hydrology")["items"], [])
            with self.assertRaises(Conflict):
                self.lookup.refresh("hydrology")
            self.now.return_value += 65
            failed = self.lookup.refresh("energy_data")
            self.assertEqual(failed["last_error"], "network_error")
            self.assertEqual(failed["status"], "stale")
            self.assertEqual(failed["items"], initial["items"])
            self.assertEqual(failed["snapshot_revision"], initial["snapshot_revision"])
            reopened = MetadataLookup(Store(self.directory))
            self.assertEqual(failed, reopened.cached("energy_data"))
            self.now.return_value += 65
            later = reopened.refresh("energy_data")
            self.assertGreater(later["snapshot_revision"], initial["snapshot_revision"])
            self.assertEqual(later["last_error"], None)
            self.assertEqual(reopened.snapshot("energy_data", initial["snapshot_revision"])["items"], initial["items"])
            with self.assertRaises(Missing):
                reopened.snapshot("hydrology", initial["snapshot_revision"])
            self.now.return_value += 86400
            self.assertEqual(reopened.cached("energy_data")["status"], "stale")
            self.assertEqual(fetch.call_count, 3)

    def test_malformed_and_oversize_do_not_replace_last_success(self):
        errors = [
            (200, b"{", {}, "invalid_response"),
            (200, b"[]", {}, "invalid_response"),
            (200, works(*[{"DOI": "10.2222/example"}] * 6), {}, "invalid_response"),
            (200, works({"title": ["Missing DOI"]}), {}, "no_usable_identifiers"),
            (200, b"", {"Content-Length": "999999"}, "response_too_large"),
            (200, b"x" * 65537, {}, "response_too_large"),
            (200, works(), {"Content-Length": "10000"}, "invalid_response"),
            (200, b"", {"Content-Encoding": "gzip"}, "invalid_response"),
            (302, b"", {"Location": "https://redirect.invalid"}, "redirect_refused"),
        ]
        with patch.object(metadata, "_fetch", return_value=works()):
            initial = self.lookup.refresh("hydrology")
            self.assertEqual(initial["status"], "fresh")
        for status, body, headers, code in errors:
            self.now.return_value += 65
            connection, client = transport(status, body, headers)
            with self.subTest(code=code), connection as tls:
                result = self.lookup.refresh("hydrology")
                self.assertEqual(result["last_error"], code)
                self.assertEqual(result["snapshot_revision"], initial["snapshot_revision"])
                self.assertEqual(result["status"], "stale")
                self.assertEqual(tls.call_count, 1)
                self.assertEqual(client.request.call_count, 1)

    def test_rate_limit_backoff_is_global_and_survives_restart(self):
        connection, client = transport(429, headers={"Retry-After": "3600"})
        with connection:
            result = self.lookup.refresh("hydrology")
            self.assertEqual(result["last_error"], "rate_limited")
            self.assertEqual(result["status"], "unavailable")
            self.assertEqual(result["next_refresh_at"], datetime.fromtimestamp(103600, UTC).isoformat())
            self.now.return_value += 3599
            with self.assertRaises(Conflict):
                MetadataLookup(Store(self.directory)).refresh("energy_data")
            self.assertEqual(client.request.call_count, 1)
        self.assertGreaterEqual(metadata._retry_delay("Fri, 31 Dec 2032 23:59:59 GMT"), 3600)
        self.assertGreaterEqual(metadata._retry_delay(None), 900)

    def test_concurrent_refresh_performs_only_one_request(self):
        started, release = Event(), Event()

        def fetch(_):
            started.set()
            release.wait(timeout=5)
            return works()

        with patch.object(metadata, "_fetch", side_effect=fetch) as handle, ThreadPoolExecutor(2) as executor:
            pending = executor.submit(self.lookup.refresh, "hydrology")
            try:
                self.assertTrue(started.wait(timeout=3))
                self.assertEqual(self.lookup.cached("hydrology")["status"], "empty")
                with self.assertRaises(Conflict):
                    self.lookup.refresh("energy_data")
            finally:
                release.set()
            self.assertEqual(pending.result(timeout=3)["status"], "fresh")
            self.assertEqual(handle.call_count, 1)

    def test_foreign_and_newer_caches_are_unchanged_on_read_and_write(self):
        path = self.directory / "crossref-v1.sqlite3"
        cases = [
            ("foreign", ["PRAGMA application_id=999", "CREATE TABLE unrelated(data)"]),
            ("headerless", ["CREATE TABLE attempts(revision INTEGER PRIMARY KEY, other TEXT)"]),
            ("newer", [f"PRAGMA application_id={metadata._APPLICATION_ID}", "PRAGMA user_version=77"]),
        ]
        for name, statements in cases:
            with self.subTest(name=name):
                path.touch(mode=0o600)
                with sqlite3.connect(path) as conn:
                    for statement in statements:
                        conn.execute(statement)
                original = path.read_bytes()
                with patch.object(metadata, "_fetch", side_effect=AssertionError):
                    for operation in (lambda: self.lookup.cached("hydrology"),
                                      lambda: self.lookup.snapshot("hydrology", 1),
                                      lambda: self.lookup.refresh("hydrology")):
                        with self.assertRaisesRegex(LabError, name):
                            operation()
                        self.assertEqual(path.read_bytes(), original)
                path.unlink()

    def test_known_headerless_cache_migrates_preserving_history_and_becomes_immutable(self):
        path = self.directory / "crossref-v1.sqlite3"
        path.touch(mode=0o600)
        # Reproduce the original headerless writer's exact DDL and normalized content.
        with sqlite3.connect(path) as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS attempts (
                        revision INTEGER PRIMARY KEY, domain TEXT NOT NULL, query TEXT NOT NULL,
                        finished INTEGER NOT NULL, retry_at INTEGER NOT NULL, error TEXT,
                        response_sha256 TEXT, items TEXT, skipped INTEGER
                    )""")
            conn.execute("INSERT INTO attempts VALUES (1,?,?,?,?,?,?,?,?)",
                         ("hydrology", metadata.QUERIES["hydrology"], 92000, 92060, None, "a" * 64, "[]", 0))
        original = path.read_bytes()
        historical = self.lookup.snapshot("hydrology", 1)
        self.assertEqual(path.read_bytes(), original)
        with patch.object(metadata, "_fetch", return_value=works({"DOI": "10.5555/example"})):
            current = self.lookup.refresh("hydrology")
        self.assertEqual(self.lookup.snapshot("hydrology", 1), historical)
        self.assertEqual(current["snapshot_revision"], 2)
        with sqlite3.connect(path) as conn:
            self.assertEqual(conn.execute("PRAGMA application_id").fetchone()[0], metadata._APPLICATION_ID)
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], 1)
            for edit in ("UPDATE attempts SET items='[]'", "DELETE FROM attempts"):
                with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                    conn.execute(edit)
        self.assertEqual(self.lookup.cached("hydrology"), current)

    def test_failed_initialization_rolls_back_schema_and_header(self):
        with patch.object(metadata, "_fetch", side_effect=KeyboardInterrupt):
            with self.assertRaises(KeyboardInterrupt):
                self.lookup.refresh("hydrology")
        with sqlite3.connect(self.directory / "crossref-v1.sqlite3") as conn:
            self.assertEqual(conn.execute("SELECT name FROM sqlite_master").fetchall(), [])
            self.assertEqual(conn.execute("PRAGMA application_id").fetchone()[0], 0)
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], 0)
        with patch.object(metadata, "_fetch", return_value=works()):
            self.assertEqual(self.lookup.refresh("hydrology")["snapshot_revision"], 1)
