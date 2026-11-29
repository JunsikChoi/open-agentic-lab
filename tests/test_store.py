import hashlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sqlite3
import tempfile
from threading import Barrier
import unittest
from unittest.mock import patch

from packages.research_core import store as db
from packages.research_core.store import Conflict, LabError, Missing, Store


class StoreTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.directory = self.root / "private"
        self.store = Store(self.directory)
        self.inputs = dict(title="Rain study", domain="hydrology", question="How does rain vary?",
                           actor="researcher", request_id="create-1")

    @staticmethod
    def add_note(project, records):
        return {}, [{"kind": "note", "payload": {"text": "비", "actor": "researcher"}}]

    def test_snapshot_and_digest_survive_reopen(self):
        first = self.store.create_project(**self.inputs, origin={"seed": "rain"})
        second = self.store.mutate(first["id"], 1, "note-1", "note", {"value": "비"}, self.add_note)
        reloaded = Store(self.directory)
        self.assertEqual(first, reloaded.project(first["id"], 1))
        self.assertEqual(second, reloaded.project(first["id"]))
        self.assertEqual([second], reloaded.projects())
        current, history = reloaded.read_project(first["id"])
        self.assertEqual(current, second)
        created, note = history
        self.assertEqual(created["payload"]["origin"], {"seed": "rain"})
        self.assertEqual(created["kind"], "project_created")
        self.assertEqual(note["revision"], 2)
        self.assertEqual(note["project_id"], first["id"])
        self.assertEqual(hashlib.sha256('{"actor":"researcher","text":"비"}'.encode()).hexdigest(), note["sha256"])
        self.assertEqual(self.directory.stat().st_mode & 0o777, 0o700)
        self.assertEqual(self.store.db_path.stat().st_mode & 0o777, 0o600)

    def test_replay_original_response_after_later_mutations(self):
        first = self.store.create_project(**self.inputs)
        pid = first["id"]
        second = self.store.mutate(pid, 1, "note-1", "note", {"k": 2, "x": 1}, self.add_note)
        self.store.mutate(pid, 2, "note-2", "note", {"k": 3}, self.add_note)
        self.assertEqual(self.store.create_project(**self.inputs), first)
        replay = self.store.mutate(pid, 1, "note-1", "note", {"x": 1, "k": 2}, lambda *_: self.fail("reapplied"))
        self.assertEqual(replay, second)
        self.assertEqual(3, len(self.store.records(pid)))
        for request in (("different", "note-1", 1), ("note", "note-1", 2), ("note", "note-3", 1)):
            command, request_id, version = request
            with self.assertRaises(Conflict):
                self.store.mutate(pid, version, request_id, command, {"k": 2, "x": 1}, self.add_note)
        with self.assertRaises(Conflict):
            self.store.create_project(**{**self.inputs, "question": "Changed?"})

    def test_rollback_on_invalid_second_record_and_retry(self):
        first = self.store.create_project(**self.inputs)
        pid = first["id"]
        def invalid(*_):
            return {"title": "Uncommitted"}, [
                {"kind": "note", "payload": {"valid": True}}, {"kind": "note", "payload": {"value": float("nan")}},
            ]
        with self.assertRaises(LabError):
            self.store.mutate(pid, 1, "n1", "note", {}, invalid)
        self.assertEqual(self.store.project(pid), first)
        self.assertEqual(len(self.store.records(pid)), 1)
        self.assertEqual(self.store.mutate(pid, 1, "n1", "note", {}, self.add_note)["revision"], 2)

    def test_concurrent_writers_compare_revision_within_transaction(self):
        pid = self.store.create_project(**self.inputs)["id"]
        barrier = Barrier(2)

        def write(name):
            store = Store(self.directory)
            barrier.wait(timeout=5)
            try:
                return store.mutate(pid, 1, name, "note", {"name": name}, self.add_note)["revision"]
            except Conflict:
                return "conflict"

        with ThreadPoolExecutor(2) as executor:
            self.assertCountEqual(executor.map(write, ["a", "b"]), [2, "conflict"])
        self.assertEqual([1, 2], [r["revision"] for r in self.store.records(pid)])

    def test_concurrent_duplicate_create_returns_one_identity(self):
        barrier = Barrier(2)

        def create(_):
            store = Store(self.directory)
            barrier.wait(timeout=5)
            return store.create_project(**self.inputs)

        with ThreadPoolExecutor(2) as executor:
            a, b = executor.map(create, range(2))
        self.assertEqual(a, b)
        self.assertEqual(len(self.store.projects()), 1)

    def test_invalid_inputs_and_unknown_project(self):
        with self.assertRaises(Missing):
            self.store.records("missing")
        with self.assertRaises(LabError):
            self.store.create_project(**{**self.inputs, "domain": "civilian_manufacturing_metrology"})
        with self.assertRaises(LabError):
            self.store.create_project(**self.inputs, origin={1: "converted key"})
        with self.assertRaises(LabError):
            self.store.create_project(**{**self.inputs, "question": " "})
        pid = self.store.create_project(**self.inputs)["id"]
        with self.assertRaises(LabError):
            self.store.mutate(pid, True, "bool", "note", {}, self.add_note)
        with self.assertRaises(LabError):
            self.store.mutate(pid, 1, "override", "note", {}, lambda *_: ({"domain": "other"}, []))
        with self.assertRaises(LabError):
            self.store.create_project(**{**self.inputs, "request_id": "oversized"},
                                      origin={"content": "a" * (1024 * 1024)})
        self.assertEqual([1], [r["revision"] for r in self.store.records(pid)])

    def test_protected_directories_and_database_links(self):
        with self.assertRaisesRegex(LabError, "outside the source"):
            Store(Path(__file__).resolve().parents[1] / "private-store-test")
        wide = self.root / "wide"
        wide.mkdir()
        wide.chmod(0o755)
        with self.assertRaisesRegex(LabError, "private"):
            Store(wide)
        other = self.root / "other"
        other.mkdir(mode=0o700)
        (other / "lab.sqlite3").symlink_to(self.store.db_path)
        with self.assertRaisesRegex(LabError, "regular file"):
            Store(other)

    def test_database_rejects_updates_and_deletes_of_journal(self):
        first = self.store.create_project(**self.inputs)
        with sqlite3.connect(self.store.db_path) as conn:
            for table in ("snapshots", "records", "requests"):
                with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                    conn.execute(f"DELETE FROM {table}")
                with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                    conn.execute(f"UPDATE {table} SET project_id = ?", ("changed",))
        self.assertEqual(first, self.store.project(first["id"]))

    def test_future_schema_or_foreign_database_is_never_migrated(self):
        with sqlite3.connect(self.store.db_path) as conn:
            conn.execute("PRAGMA user_version=22")
        with self.assertRaisesRegex(LabError, "schema changed"):
            self.store.create_project(**self.inputs)
        with self.assertRaisesRegex(LabError, "newer"):
            Store(self.directory)
        with sqlite3.connect(self.store.db_path) as conn:
            self.assertEqual(22, conn.execute("PRAGMA user_version").fetchone()[0])

        foreign = self.root / "foreign"
        foreign.mkdir(mode=0o700)
        path = foreign / "lab.sqlite3"
        path.touch(mode=0o600)
        with sqlite3.connect(path) as conn:
            conn.execute("CREATE TABLE other(id)")
        with self.assertRaisesRegex(LabError, "unrecognized"):
            Store(foreign)
        with sqlite3.connect(path) as conn:
            self.assertEqual([("other",)], conn.execute("SELECT name FROM sqlite_master").fetchall())
            self.assertEqual(0, conn.execute("PRAGMA user_version").fetchone()[0])


    def test_initial_migration_is_atomic_and_retryable(self):
        directory = self.root / "new"
        with patch.object(db, "_SCHEMA", db._SCHEMA + ("INVALID MIGRATION",)):
            with self.assertRaises(sqlite3.OperationalError):
                Store(directory)
        with sqlite3.connect(directory / "lab.sqlite3") as conn:
            self.assertEqual([], conn.execute("SELECT name FROM sqlite_master").fetchall())
            self.assertEqual(0, conn.execute("PRAGMA user_version").fetchone()[0])
        self.assertEqual([], Store(directory).projects())

    def test_block_reads_and_writes_when_restored_record_fails_its_digest(self):
        first = self.store.create_project(**self.inputs)
        # Simulate a damaged restore using a direct test-only connection.
        with sqlite3.connect(self.store.db_path) as conn:
            conn.execute("DROP TRIGGER forbid_records_UPDATE")
            conn.execute("UPDATE records SET payload = '{}' WHERE project_id=?", (first["id"],))
        with self.assertRaisesRegex(LabError, "digest mismatch"):
            self.store.read_project(first["id"])
        with self.assertRaisesRegex(LabError, "digest mismatch"):
            self.store.mutate(first["id"], 1, "note", "note", {}, self.add_note)
        self.assertEqual(self.store.project(first["id"]), first)

    def test_v2_lab_migrates_to_v3_preserving_projects(self):
        first = self.store.create_project(**self.inputs)
        with sqlite3.connect(self.store.db_path) as conn:
            for table in db._V3_TABLES:
                conn.execute(f"DROP TABLE {table}")
            conn.execute("PRAGMA user_version = 2")
        reopened = Store(self.directory)
        self.assertEqual(reopened.project(first["id"]), first)
        with sqlite3.connect(self.store.db_path) as conn:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], 3)
            tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertTrue(set(db._V3_TABLES) <= tables)
        self.assertEqual(reopened.custom_domains(), [])
        self.assertEqual(reopened.settings()["revision"], 0)

    def test_v3_tables_are_append_only(self):
        self.store.save_settings({"max_role_calls": 3}, actor="researcher", request_id="settings")
        self.store.register_domain({"id": "materials_science", "label_en": "M"}, request_id="domain")
        with sqlite3.connect(self.store.db_path) as conn:
            # Row triggers need rows; synthesis tables are exercised in tests.test_arxiv_synthesis.
            for table in ("custom_domains", "lab_settings"):
                with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                    conn.execute(f"DELETE FROM {table}")
                with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                    conn.execute(f"UPDATE {table} SET created_at = 'changed'")
        with self.assertRaises(LabError):
            self.store.register_domain({"id": "hydrology"}, request_id="builtin")
        with self.assertRaises(LabError):
            self.store.create_project(**{**self.inputs, "request_id": "forged"},
                                      origin={"kind": "synthesized_candidate"})
        self.assertEqual(self.store.create_project(**{**self.inputs, "domain": "materials_science"})["domain"],
                         "materials_science")
        with sqlite3.connect(self.store.db_path) as conn:
            conn.execute("DROP TRIGGER forbid_lab_settings_UPDATE")
            conn.execute("UPDATE lab_settings SET document = '{}'")
        with self.assertRaisesRegex(LabError, "digest mismatch"):
            self.store.settings()

    def test_v3_migration_is_atomic_and_retryable(self):
        first = self.store.create_project(**self.inputs)
        with sqlite3.connect(self.store.db_path) as conn:
            for table in db._V3_TABLES:
                conn.execute(f"DROP TABLE {table}")
            conn.execute("PRAGMA user_version = 2")
        with patch.object(db, "_SCHEMA_V3", db._SCHEMA_V3 + ("INVALID MIGRATION",)):
            with self.assertRaises(sqlite3.OperationalError):
                Store(self.directory)
        with sqlite3.connect(self.store.db_path) as conn:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], 2)
            tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertFalse(set(db._V3_TABLES) & tables)
        reopened = Store(self.directory)
        self.assertEqual(reopened.project(first["id"]), first)
        self.assertEqual(reopened.allowed_domains(), db.DOMAINS)
