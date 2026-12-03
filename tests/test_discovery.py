import json
import os
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from html.parser import HTMLParser
from importlib.resources import files
from pathlib import Path
from unittest.mock import patch
from threading import Barrier
from urllib.parse import urlsplit

from apps.portal.build import build
from packages.discovery import REVIEW_CHECKS, accept, candidates, triage, triage_history
from packages.discovery.catalogue import _catalogue
from packages.research_core import store as storage
from packages.research_core.store import Conflict, LabError, Store


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.references = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("href", "src"):
                self.references.append(value)


class DiscoveryTests(unittest.TestCase):
    def setUp(self):
        self.seeds = json.loads(files("examples").joinpath("opportunities.json").read_bytes())

    def test_search_rank_and_metadata(self):
        rows = candidates()
        self.assertEqual(len(rows), 5)
        self.assertEqual(rows[0]["score"], 92)
        self.assertEqual([r["id"] for r in candidates("CAMELS-kr", "hydrology")], ["korean-streamflow"])
        self.assertEqual(len(candidates(domain="energy_data")), 2)
        self.assertFalse(candidates(domain="climate_science"))
        self.assertFalse(candidates("exact title missing"))
        self.assertTrue(all(row["status"] == "candidate" and row["revision"] == 1 for row in rows))
        with self.assertRaises(LabError):
            candidates(domain="outside-scope")

    def test_missing_unlisted_or_duplicate_record(self):
        cases = [
            self.seeds[:-1],
            self.seeds + [self.seeds[0]],
            self.seeds + [dict(self.seeds[0], id="unreleased")],
            [dict(self.seeds[0], question="Unreviewed revision"), *self.seeds[1:]],
        ]
        for index, case in enumerate(cases):
            with self.subTest(index=index), self.assertRaises(LabError):
                _catalogue(json.dumps(case).encode())

    def test_reject_malformed_metadata(self):
        cases = [
            ("source_id", ""), ("source_date", "2026-02-31"),
            ("domain", "outside-scope"), ("status", "verified"), ("score", 100),
            ("source_url", "javascript:alert(1)"), ("data_url", "https://private@example.org/data"),
            ("additional_data_urls", None), ("criteria", {"scope": 1}),
            ("criteria", dict(self.seeds[0]["criteria"], validation=True)),
            ("internal_notes", "private field"),
        ]
        for key, value in cases:
            with self.subTest(field=key, value=value), self.assertRaises(LabError):
                _catalogue(json.dumps([dict(self.seeds[0], **{key: value}), *self.seeds[1:]]).encode())
        del self.seeds[0]["source_id"]
        with self.assertRaisesRegex(LabError, "Missing"):
            _catalogue(json.dumps(self.seeds).encode())
        with self.assertRaisesRegex(LabError, "Duplicate"):
            _catalogue(b'[{"id":1,"id":2}]')

    def test_decision_freezes_brief_and_notes_and_replays(self):
        with tempfile.TemporaryDirectory() as folder:
            store = Store(Path(folder))
            seed = candidates()[0]
            self.assertFalse(store.projects())
            checks = {key: f"Recorded {key} check for fixture test only" for key in REVIEW_CHECKS}
            inputs = (store, seed["id"], "Local tester", "Software verification", "request")
            for bad_hash, bad_checks in [
                ("stale-hash", checks), (seed["sha256"], {}),
                (seed["sha256"], dict(checks, data_rights=" ")),
            ]:
                with self.assertRaises(LabError):
                    accept(*inputs, expected_sha256=bad_hash, checks=bad_checks)
                self.assertFalse(store.projects())
            project = accept(*inputs, expected_sha256=seed["sha256"], checks=checks)
            self.assertEqual(project["stage"], "literature")
            replay = accept(*inputs, expected_sha256=seed["sha256"], checks=checks)
            self.assertEqual(replay["id"], project["id"])
            self.assertEqual(len(store.records(project["id"])), 1)
            frozen = Store(Path(folder)).project(project["id"])["origin"]
            self.assertEqual(frozen["candidate"], seed)
            self.assertEqual(frozen["checks"], checks)
            with self.assertRaises(Conflict):
                accept(*inputs, expected_sha256=seed["sha256"], checks=dict(checks, source="changed"))

    def test_snapshots_do_not_leak_mutations_between_reads(self):
        first = candidates()
        original = deepcopy(first)
        first[0]["criteria"]["validation"] = 0
        first[0]["additional_data_urls"].append("https://example.org/")
        self.assertEqual(candidates(), original)


class TriageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name))
        self.seed = candidates()[0]
        self.digest = self.seed["sha256"]
        self.identifier = self.seed["id"]
        self.notes = {key: "Test attestation" for key in REVIEW_CHECKS}

    def choose(self, decision, revision, request_id):
        args = (self.store, self.identifier, "Tester", "Private review rationale", request_id)
        kwargs = {"expected_sha256": self.digest, "expected_triage_revision": revision}
        if decision == "accepted":
            return accept(*args, checks=self.notes, **kwargs)
        return triage(*args, decision=decision, **kwargs)

    def test_private_history_reconsideration_and_late_retry(self):
        self.assertEqual(triage_history(self.store, self.identifier), [])
        first = self.choose("deferred", 0, "t1")
        self.choose("declined", 1, "t2")
        self.assertFalse(self.store.projects())
        with self.assertRaises(Conflict):
            self.choose("accepted", 0, "stale")
        project = self.choose("accepted", 2, "t3")
        self.assertEqual(self.choose("deferred", 0, "t1"), first)
        self.assertEqual(self.choose("accepted", 2, "t3"), project)
        self.assertEqual(self.store.triage_history(self.identifier)[-1]["project_id"], project["id"])
        history = triage_history(Store(Path(self.temp.name)), self.identifier)
        self.assertEqual([(e["decision"], e["triage_revision"]) for e in history],
                         [("deferred", 1), ("declined", 2), ("accepted", 3)])
        self.assertTrue(all(entry["candidate"] == self.seed for entry in history))
        self.assertEqual([r["project_id"] for r in history], [None, None, project["id"]])
        self.assertEqual(len(self.store.projects()), 1)
        out = Path(self.temp.name) / "test-public-build"
        with patch.dict(os.environ, {"OAL_DATA_DIR": self.temp.name}):
            build(out)
        self.assertFalse(any(b"Private review rationale" in f.read_bytes() for f in out.rglob("*") if f.is_file()))

    def test_retry_old_release_without_authorizing_new_decisions_on_it(self):
        first = self.choose("deferred", 0, "prior")
        project = self.choose("accepted", 1, "accept")
        with patch("packages.discovery.catalogue.candidates", return_value=[]):
            self.assertEqual(self.choose("deferred", 0, "prior"), first)
            self.assertEqual(self.choose("accepted", 1, "accept"), project)
            with self.assertRaisesRegex(LabError, "Unknown candidate"):
                self.choose("declined", 2, "new")
            with self.assertRaises(Conflict):
                self.choose("declined", 1, "prior")

    def test_rejects_invalid_choices_versions_and_request_reuse(self):
        for decision, revision in [("accepted-via-triage", 0), ("deferred", -1), ("declined", True)]:
            with self.subTest(decision=decision, revision=revision), self.assertRaises(LabError):
                self.choose(decision, revision, "new")
        self.choose("deferred", 0, "review-1")
        with self.assertRaises(Conflict):
            self.choose("declined", 1, "review-1")
        normal = dict(title="Field study", domain="hydrology", question="What varies?", actor="Tester")
        with self.assertRaises(Conflict):
            self.store.create_project(**normal, request_id="review-1")
        self.store.create_project(**normal, request_id="study-1")
        with self.assertRaises(Conflict):
            self.choose("deferred", 1, "study-1")
        with sqlite3.connect(self.store.db_path) as conn:
            with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                conn.execute("DELETE FROM candidate_decisions")

    def test_competing_reviews_and_failed_acceptance_are_atomic(self):
        with patch("packages.research_core.candidate_journal.append", side_effect=OSError("test failure")):
            with self.assertRaises(OSError):
                self.choose("accepted", 0, "new")
        self.assertFalse(self.store.projects())
        self.assertFalse(self.store.triage_history(self.identifier))
        barrier = Barrier(2)
        def compete(decision):
            barrier.wait(5)
            try:
                self.choose(decision, 0, decision)
                return decision
            except Conflict:
                return "conflict"
        with ThreadPoolExecutor(2) as executor:
            outcomes = list(executor.map(compete, ["accepted", "deferred"]))
        self.assertEqual(outcomes.count("conflict"), 1)
        self.assertEqual(len(self.store.projects()), int("accepted" in outcomes))
        self.assertEqual(len(self.store.triage_history(self.identifier)), 1)

    def test_v1_acceptances_are_backfilled_and_keep_their_original_retries(self):
        origin = {"kind": "offline_candidate", "candidate": self.seed, "decision": "accepted_for_local_study",
                  "reviewer": "A", "rationale": "Original notes", "checks": self.notes}
        inputs = {"title": self.seed["title"], "domain": self.seed["domain"], "question": self.seed["question"],
                  "actor": "A", "origin": origin}
        digest = storage._digest(storage._object({"operation": "create_project", "inputs": inputs}))
        now = "2026-11-28T00:00:00+00:00"
        with sqlite3.connect(self.store.db_path) as conn:
            conn.execute("DROP TABLE candidate_decisions")
            conn.execute("PRAGMA user_version = 1")
            for index in (1, 2):
                project = {key: inputs[key] for key in ("title", "domain", "question", "origin")}
                project.update(id=f"v1-{index}", revision=1, stage="literature", status="draft",
                               created_at=now, updated_at=now)
                # Materialize the v1 wire format independently of the active writer.
                conn.execute("INSERT INTO snapshots VALUES (?,?,?)",
                             (project["id"], 1, storage._object(project)))
                encoded = storage._object(inputs)
                conn.execute("INSERT INTO records (id,project_id,revision,kind,payload,sha256,created_at) "
                             "VALUES (?,?,?,?,?,?,?)",
                             (f"entry-{index}", project["id"], 1, "project_created", encoded,
                              storage._digest(encoded), now))
                conn.execute("INSERT INTO requests VALUES (?,?,?,?)", (f"old-{index}", digest, project["id"], 1))
        reopened = Store(Path(self.temp.name))
        history = triage_history(reopened, self.identifier)
        self.assertEqual([entry["project_id"] for entry in history], ["v1-1", "v1-2"])
        for index in (1, 2):
            retry = accept(reopened, self.identifier, "A", "Original notes", f"old-{index}",
                           expected_sha256=self.digest, checks=self.notes)
            self.assertEqual(retry["id"], f"v1-{index}")
            self.assertEqual(retry, reopened.create_project(**inputs, request_id=f"old-{index}"))
        self.assertEqual(len(Store(Path(self.temp.name)).triage_history(self.identifier)), 2)


class PortalTests(unittest.TestCase):
    def test_static_build_is_data_only_and_repeatable(self):
        with tempfile.TemporaryDirectory() as folder:
            first = Path(folder) / "public"
            second = Path(folder) / "rebuilt"
            private_lab = Path(folder) / "private-lab"
            with patch.dict(os.environ, {"OAL_DATA_DIR": str(private_lab)}):
                build(first)
                build(second)
            self.assertFalse(private_lab.exists())
            self.assertEqual(
                {p.relative_to(first): p.read_bytes() for p in first.rglob("*") if p.is_file()},
                {p.relative_to(second): p.read_bytes() for p in second.rglob("*") if p.is_file()},
            )
            self.assertIn("No reviewed research results", (first / "results.html").read_text())
            self.assertIn("No candidate brief", (first / "field-climate_science.html").read_text())
            energy = (first / "field-energy_data.html").read_text()
            self.assertIn('href="solar-pv.html"', energy)
            self.assertNotIn('href="korean-streamflow.html"', energy)
            for candidate in candidates():
                brief = first / f'{candidate["id"]}-v{candidate["revision"]}.json'
                self.assertEqual(json.loads(brief.read_bytes()), candidate)
            for page in first.glob("*.html"):
                links = Links()
                links.feed(page.read_text())
                for ref in links.references:
                    parts = urlsplit(ref)
                    if not parts.scheme and parts.path:  # a bare "#fragment" stays on the same page
                        self.assertTrue((first / parts.path).is_file(), f"Broken link in {page.name}: {ref}")

    def test_builder_preserves_existing_directory_and_files(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)
            prior = target / "index.html"
            prior.write_text("existing")
            with self.assertRaises(FileExistsError):
                build(target)
            self.assertEqual(prior.read_text(), "existing")
            self.assertEqual(list(target.iterdir()), [prior])

    def test_builder_rejects_symlinked_asset_ancestors_and_files(self):
        from apps.portal.build import _check_no_symlink

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            real_apps = root / "real_apps"
            (real_apps / "portal").mkdir(parents=True)
            (real_apps / "portal" / "portal.css").write_text("/* ok */")
            (real_apps / "dashboard" / "static" / "fonts").mkdir(parents=True)
            (real_apps / "dashboard" / "static" / "fonts" / "font.woff2").write_bytes(b"woff2")

            # Symlinked `apps` parent directory is rejected when check_parent=True
            link_apps = root / "apps"
            link_apps.symlink_to(real_apps)
            with self.assertRaises(ValueError):
                _check_no_symlink(link_apps / "portal", check_parent=True)
            with self.assertRaises(ValueError):
                _check_no_symlink(link_apps / "dashboard", "static", "fonts", check_parent=True)

            # Symlinked package root or leaf asset file is rejected
            link_portal = root / "portal_link"
            link_portal.symlink_to(real_apps / "portal")
            with self.assertRaises(ValueError):
                _check_no_symlink(link_portal, "portal.css")

            link_font = real_apps / "dashboard" / "static" / "fonts" / "link.woff2"
            link_font.symlink_to(real_apps / "dashboard" / "static" / "fonts" / "font.woff2")
            with self.assertRaises(ValueError):
                _check_no_symlink(real_apps / "dashboard", "static", "fonts", "link.woff2", check_parent=True)

            # Valid real paths pass
            resolved = _check_no_symlink(real_apps / "dashboard", "static", "fonts", "font.woff2", check_parent=True)
            self.assertEqual(resolved.read_bytes(), b"woff2")

    def test_builder_stages_atomically_on_write_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "public"
            original_open = Path.open
            calls = 0

            def failing_open(path_self: Path, *args, **kwargs):
                nonlocal calls
                if ".oal-portal-stage-" in str(path_self):
                    calls += 1
                    if calls >= 3:
                        raise UnicodeEncodeError("utf-8", "", 0, 1, "injected encoding failure")
                return original_open(path_self, *args, **kwargs)

            with patch.object(Path, "open", failing_open):
                with self.assertRaises(UnicodeEncodeError):
                    build(target)

            # No partial output or staging directory left behind; retry succeeds cleanly.
            self.assertFalse(target.exists())
            self.assertEqual(list(Path(folder).iterdir()), [])
            build(target)
            self.assertTrue((target / "index.html").is_file())
