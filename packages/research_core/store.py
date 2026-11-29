"""Single-investigator SQLite journal. Domain commands own scientific validation."""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import stat
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from copy import deepcopy
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from . import candidate_journal


DOMAINS = (
    "observational_astronomy", "hydrology", "climate_science",
    "environmental_monitoring", "energy_data",
)
SCHEMA_VERSION = 3
_APPLICATION_ID = 0x4F414C  # OAL
_MAX_JSON_BYTES = 1_048_576
_STAGES = ("literature", "hypothesis", "data", "analysis", "validation", "manuscript", "review", "ready")
_STATUSES = ("draft", "review_pending", "changes_requested", "paused", "rejected", "approved")
# Project origins that only a trusted discovery acceptance command may create.
REVIEWED_ORIGINS = ("offline_candidate", "synthesized_candidate")
Document = dict[str, Any]
Apply = Callable[[Document, list[Document]], tuple[Document, list[Document]]]


class LabError(ValueError):
    """Invalid input or an unsupported local store."""


class Conflict(LabError):
    """A request ID or expected revision conflicts with the journal."""


class Missing(LabError):
    """The requested project or revision does not exist."""


def _text(value: str, name: str, limit: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise LabError(f"{name} must be non-empty text of at most {limit} characters")
    return value


def _object(value: Document) -> str:
    """Serialize bytes exactly once for hashing and storage, refusing lossy JSON."""
    if not isinstance(value, dict):
        raise LabError("expected a JSON object")
    try:
        encoded = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
        if len(encoded.encode("utf-8")) > _MAX_JSON_BYTES:
            raise LabError("JSON object exceeds the 1 MiB limit")
        if json.loads(encoded) != value:
            raise LabError("JSON object must contain only JSON-native values and string keys")
    except LabError:
        raise
    except (ValueError, TypeError, UnicodeError, RecursionError) as err:
        raise LabError("invalid JSON object") from err
    return encoded


def _digest(encoded: str) -> str:
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _revision(value: int) -> int:
    if type(value) is not int or not 1 <= value < 2**63:
        raise LabError("revision must be a positive integer")
    return value


def _private_directory(directory: Path) -> Path:
    path = Path(directory).expanduser().resolve()
    # A wheel also supports private data without assuming site-packages is a checkout.
    for candidate in (Path(__file__).resolve().parents[2], *path.parents, path):
        if (candidate / "AGENTS.md").is_file() and (candidate / "packages/research_core/store.py").is_file():
            if path.is_relative_to(candidate):
                raise LabError("choose a private data directory outside the source checkout")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = path.stat()
    if not stat.S_ISDIR(info.st_mode) or info.st_mode & 0o077 or info.st_uid != os.getuid():
        raise LabError("data directory must be private, owned by this user, with mode 0700")
    return path


_SCHEMA = (
    """CREATE TABLE snapshots (
        project_id TEXT NOT NULL, revision INTEGER NOT NULL, document TEXT NOT NULL,
        PRIMARY KEY (project_id, revision)
    )""",
    """CREATE TABLE records (
        sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL,
        revision INTEGER NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
        sha256 TEXT NOT NULL, created_at TEXT NOT NULL,
        FOREIGN KEY (project_id, revision) REFERENCES snapshots (project_id, revision)
    )""",
    "CREATE INDEX records_by_project ON records(project_id, sequence)",
    """CREATE TABLE requests (
        request_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
        project_id TEXT NOT NULL, revision INTEGER NOT NULL,
        FOREIGN KEY (project_id, revision) REFERENCES snapshots (project_id, revision)
    )""",
)


# Schema v3: operator registry, model-synthesized proposals and local settings. Each table is
# append-only; a later revision supersedes an earlier one without rewriting it.
_SCHEMA_V3 = (
    """CREATE TABLE custom_domains (
        id TEXT NOT NULL, revision INTEGER NOT NULL, request_id TEXT NOT NULL UNIQUE,
        fingerprint TEXT NOT NULL, document TEXT NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY (id, revision)
    )""",
    """CREATE TABLE synthesis_runs (
        sequence INTEGER PRIMARY KEY, request_id TEXT NOT NULL,
        phase TEXT NOT NULL CHECK (phase IN ('reserved', 'finished')),
        fingerprint TEXT NOT NULL, document TEXT NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL,
        UNIQUE (request_id, phase)
    )""",
    """CREATE TABLE synthesized_candidates (
        id TEXT PRIMARY KEY, domain TEXT NOT NULL, snapshot_id TEXT NOT NULL, request_id TEXT NOT NULL,
        document TEXT NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL
    )""",
    "CREATE INDEX synthesized_by_domain ON synthesized_candidates(domain, created_at)",
    """CREATE TABLE lab_settings (
        revision INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
        document TEXT NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL
    )""",
)
_V3_TABLES = ("custom_domains", "synthesis_runs", "synthesized_candidates", "lab_settings")


def _forbid_changes(conn: sqlite3.Connection, table: str) -> None:
    for action in ("UPDATE", "DELETE"):
        conn.execute(
            f"CREATE TRIGGER IF NOT EXISTS forbid_{table}_{action} BEFORE {action} ON {table} "
            "BEGIN SELECT RAISE(ABORT, 'immutable lab record'); END"
        )


def _migrate_v3(conn: sqlite3.Connection) -> None:
    # Tolerate a re-run over objects this exact DDL already created (e.g. a restored partial upgrade).
    for statement in _SCHEMA_V3:
        conn.execute(statement.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ", 1)
                     .replace("CREATE INDEX ", "CREATE INDEX IF NOT EXISTS ", 1))
    for table in _V3_TABLES:
        _forbid_changes(conn, table)


def _stored(row: sqlite3.Row, label: str) -> Document:
    if _digest(row["document"]) != row["sha256"]:
        raise LabError(f"{label} digest mismatch")
    try:
        document = json.loads(row["document"])
    except (ValueError, RecursionError) as exc:
        raise LabError(f"invalid stored {label}") from exc
    if not isinstance(document, dict):
        raise LabError(f"invalid stored {label}")
    return document


class Store:
    """Open a private lab, creating or migrating its database atomically."""

    def __init__(self, directory: Path):
        self.directory = _private_directory(directory)
        self.db_path = self.directory / "lab.sqlite3"
        # Creating via sqlite alone inherits the process umask.
        if self.db_path.is_symlink():
            raise LabError("the lab database must be a regular file in the data directory")
        fd = os.open(self.db_path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.getuid():
                raise LabError("invalid lab database file")
            if info.st_mode & 0o077:
                raise LabError("the lab database must be private (mode 0600)")
        finally:
            os.close(fd)
        with self._session(write=True, initializing=True) as conn:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            app_id = conn.execute("PRAGMA application_id").fetchone()[0]
            if version > SCHEMA_VERSION:
                raise LabError(f"database schema {version} is newer than supported version {SCHEMA_VERSION}")
            if version == 0:
                if app_id or conn.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone():
                    raise LabError("refusing to initialize an unrecognized database")
                for statement in _SCHEMA:
                    conn.execute(statement)
                for table in ("snapshots", "records", "requests"):
                    _forbid_changes(conn, table)
                conn.execute(f"PRAGMA application_id = {_APPLICATION_ID}")
                conn.execute("PRAGMA user_version = 1")
                version = 1
            elif app_id != _APPLICATION_ID:
                raise LabError("unrecognized database application")
            if version == 1:
                candidate_journal.migrate_v2(conn)
                conn.execute("PRAGMA user_version = 2")
                version = 2
            if version == 2:
                _migrate_v3(conn)
                conn.execute("PRAGMA user_version = 3")

    @contextmanager
    def _session(self, *, write: bool = False, initializing: bool = False) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, timeout=10, isolation_level=None)
        try:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            if not initializing:
                version = conn.execute("PRAGMA user_version").fetchone()[0]
                if version != SCHEMA_VERSION:
                    raise LabError(f"database schema changed to {version}; reopen with a compatible version")
                if conn.execute("PRAGMA application_id").fetchone()[0] != _APPLICATION_ID:
                    raise LabError("unrecognized database application")
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    @staticmethod
    def _project(conn: sqlite3.Connection, project_id: str, revision: int | None = None) -> Document:
        if revision is None:
            row = conn.execute(
                "SELECT document FROM snapshots WHERE project_id=? ORDER BY revision DESC LIMIT 1", (project_id,)
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT document FROM snapshots WHERE project_id=? AND revision=?", (project_id, revision)
            ).fetchone()
        if row is None:
            raise Missing("unknown project or revision")
        return json.loads(row["document"])

    def project(self, project_id: str, revision: int | None = None) -> Document:
        _text(project_id, "project ID", 128)
        if revision is not None:
            _revision(revision)
        with self._session() as conn:
            return self._project(conn, project_id, revision)

    def projects(self) -> list[Document]:
        with self._session() as conn:
            rows = conn.execute("""
                SELECT s.document FROM snapshots s JOIN
                (SELECT project_id, MAX(revision) AS revision FROM snapshots GROUP BY project_id) latest
                USING(project_id, revision) ORDER BY s.project_id
            """)
            return [json.loads(row["document"]) for row in rows]

    @staticmethod
    def _records(conn: sqlite3.Connection, project_id: str) -> list[Document]:
        rows = conn.execute(
            "SELECT id, project_id, revision, kind, payload, sha256, created_at FROM records "
            "WHERE project_id=? ORDER BY sequence", (project_id,),
        )
        records = []
        for row in rows:
            if _digest(row["payload"]) != row["sha256"]:
                raise LabError(f"record digest mismatch for {row['id']}")
            try:
                payload = json.loads(row["payload"])
            except (ValueError, RecursionError) as exc:
                raise LabError(f"invalid stored payload for {row['id']}") from exc
            if not isinstance(payload, dict):
                raise LabError(f"invalid stored payload for {row['id']}")
            records.append({**row, "payload": payload})
        return records

    def read_project(self, project_id: str) -> tuple[Document, list[Document]]:
        """Read the current snapshot and journal under one SQLite read transaction."""
        _text(project_id, "project ID", 128)
        with self._session() as conn:
            return self._project(conn, project_id), self._records(conn, project_id)

    def records(self, project_id: str) -> list[Document]:
        return self.read_project(project_id)[1]

    def _replay(self, conn: sqlite3.Connection, request_id: str, fingerprint: str) -> Document | None:
        prior = conn.execute("SELECT * FROM requests WHERE request_id=?", (request_id,)).fetchone()
        if prior is None:
            if conn.execute("SELECT 1 FROM candidate_decisions WHERE request_id=?", (request_id,)).fetchone():
                raise Conflict("request ID was already used for a candidate decision")
            return None
        if prior["fingerprint"] != fingerprint:
            raise Conflict("request ID was already used for different input")
        return self._project(conn, prior["project_id"], prior["revision"])

    @staticmethod
    def _append_record(conn: sqlite3.Connection, project: Document, entry: Document, when: str) -> None:
        if not isinstance(entry, dict) or set(entry) != {"kind", "payload"}:
            raise LabError("record must contain exactly kind and payload")
        kind = _text(entry["kind"], "record kind", 120)
        encoded = _object(entry["payload"])
        conn.execute(
            "INSERT INTO records (id,project_id,revision,kind,payload,sha256,created_at) VALUES (?,?,?,?,?,?,?)",
            (str(uuid4()), project["id"], project["revision"], kind, encoded, _digest(encoded), when),
        )

    def _save(self, conn: sqlite3.Connection, project: Document, entries: list[Document],
              request_id: str, fingerprint: str) -> None:
        conn.execute("INSERT INTO snapshots VALUES (?,?,?)", (project["id"], project["revision"], _object(project)))
        for entry in entries:
            self._append_record(conn, project, entry, project["updated_at"])
        conn.execute("INSERT INTO requests VALUES (?,?,?,?)", (request_id, fingerprint, project["id"], project["revision"]))

    def finish_provider_run(self, project_id: str, reservation_id: str, result: Document) -> None:
        """Append one operational receipt; completing it cannot advance a scientific revision."""
        with self._session(write=True) as conn:
            project = self._project(conn, project_id)
            records = self._records(conn, project_id)
            reservation = next((r for r in records if r["id"] == reservation_id
                                and r["kind"] == "provider_reservation"), None)
            if reservation is None:
                raise Missing("unknown local inference reservation")
            if any(r["kind"] == "provider_run" and r["payload"].get("reservation_id") == reservation_id
                   for r in records):
                return
            fields = {"status", "output", "error_code", "finished_at", "duration_ms",
                      "input_tokens", "output_tokens", "system_fingerprint"}
            if set(result) != fields or result["status"] not in ("succeeded", "failed"):
                raise LabError("invalid local inference receipt")
            payload = {**reservation["payload"], **result, "reservation_id": reservation_id}
            if project["revision"] != reservation["revision"]:
                payload.update(status="stale", output=None, error_code="project_revised")
            self._append_record(conn, project, {"kind": "provider_run", "payload": payload}, datetime.now(UTC).isoformat())

    def create_project(self, *, title: str, domain: str, question: str, actor: str,
                       request_id: str, origin: Document | None = None) -> Document:
        _text(title, "title", 200)
        _text(question, "question", 1000)
        _text(actor, "actor", 120)
        _text(request_id, "request ID", 128)
        if not isinstance(domain, str):
            raise LabError("unsupported research domain")
        if origin is not None:
            _object(origin)
        inputs = {"title": title, "question": question, "domain": domain, "actor": actor, "origin": origin}
        fingerprint = _digest(_object({"operation": "create_project", "inputs": inputs}))
        with self._session(write=True) as conn:
            replay = self._replay(conn, request_id, fingerprint)
            if replay is not None:
                return replay
            if domain not in self._allowed_domains(conn):
                raise LabError("unsupported research domain; register a reviewed custom domain first")
            if origin is not None and origin.get("kind") in REVIEWED_ORIGINS:
                raise LabError("open a reviewed candidate through the discovery acceptance command")
            return self._new_project(conn, inputs, request_id, fingerprint, datetime.now(UTC).isoformat())

    def _new_project(self, conn: sqlite3.Connection, inputs: Document, request_id: str,
                     fingerprint: str, now: str) -> Document:
        project = {key: inputs[key] for key in ("title", "question", "domain", "origin")}
        project.update(id=str(uuid4()), revision=1, stage="literature", status="draft",
                       created_at=now, updated_at=now)
        self._save(conn, project, [{"kind": "project_created", "payload": inputs}], request_id, fingerprint)
        return project

    @staticmethod
    def _read_triage(row: sqlite3.Row) -> Document:
        if _digest(row["document"]) != row["sha256"]:
            raise LabError("candidate decision digest mismatch")
        return json.loads(row["document"])

    def triage_history(self, candidate_id: str) -> list[Document]:
        _text(candidate_id, "candidate ID", 128)
        with self._session() as conn:
            rows = conn.execute("SELECT * FROM candidate_decisions WHERE candidate_id=? ORDER BY revision",
                                (candidate_id,))
            return [self._read_triage(row) for row in rows]

    def candidate_for_retry(self, request_id: str) -> Document | None:
        """Resolve an already recorded brief, even if a software upgrade removed its release."""
        _text(request_id, "request ID", 128)
        with self._session() as conn:
            prior = conn.execute("SELECT * FROM candidate_decisions WHERE request_id=?", (request_id,)).fetchone()
            return self._read_triage(prior)["candidate"] if prior else None

    def decide_candidate(self, *, candidate: Document, actor: str, rationale: str, request_id: str,
                         decision: str, expected_triage_revision: int, checks: Document | None = None,
                         origin_kind: str = "offline_candidate") -> Document:
        """Persist a trusted discovery command and, for acceptance, create its project atomically.

        A ``synthesized_candidate`` must match its immutable stored row exactly, checked in the same
        write transaction, so a client cannot alter a model proposal before it is accepted.
        """
        if origin_kind not in REVIEWED_ORIGINS:
            raise LabError("unknown candidate origin")
        _object(candidate)
        candidate_id = _text(candidate.get("id"), "candidate ID", 128)
        _text(actor, "actor", 120)
        _text(rationale, "rationale", 2000)
        _text(request_id, "request ID", 128)
        if type(expected_triage_revision) is not int or not 0 <= expected_triage_revision < 2**63 - 1:
            raise LabError("expected triage revision must be a nonnegative integer")
        if decision not in ("accepted", "deferred", "declined"):
            raise LabError("unknown candidate decision")
        if not isinstance(candidate.get("domain"), str):
            raise LabError("unsupported research domain")
        if decision == "accepted":
            _text(candidate.get("title"), "title", 200)
            _text(candidate.get("question"), "question", 1000)
            _object(checks)
        elif checks is not None:
            raise LabError("acceptance notes belong to an accepted decision")
        digest = candidate_journal.fingerprint(candidate, actor, rationale, decision, checks, expected_triage_revision)
        with self._session(write=True) as conn:
            prior = conn.execute("SELECT * FROM candidate_decisions WHERE request_id=?", (request_id,)).fetchone()
            if prior is not None:
                if prior["fingerprint"] != digest:
                    raise Conflict("request ID was already used for different input")
                entry = self._read_triage(prior)
                return self._project(conn, entry["project_id"], 1) if entry["project_id"] else entry
            if conn.execute("SELECT 1 FROM requests WHERE request_id=?", (request_id,)).fetchone():
                raise Conflict("request ID was already used for a project command")
            if candidate["domain"] not in self._allowed_domains(conn):
                raise LabError("unsupported research domain")
            if origin_kind == "synthesized_candidate":
                stored = self._synthesized(conn, candidate_id)
                if stored != candidate:
                    raise Conflict("synthesized candidate differs from its stored revision")
            revision = candidate_journal.current_revision(conn, candidate_id)
            if revision != expected_triage_revision:
                raise Conflict(f"stale candidate decision; current triage revision is {revision}")
            now = datetime.now(UTC).isoformat()
            project = None
            if decision == "accepted":
                origin = {"kind": origin_kind, "candidate": candidate, "decision": "accepted_for_local_study",
                          "reviewer": actor, "rationale": rationale, "checks": checks}
                inputs = {"title": candidate["title"], "domain": candidate["domain"], "question": candidate["question"],
                          "origin": origin, "actor": actor}
                project = self._new_project(conn, inputs, request_id, digest, now)
            entry = candidate_journal.append(
                conn, candidate=candidate, revision=revision + 1, request_id=request_id, request_hash=digest,
                actor=actor, rationale=rationale, decision=decision, checks=checks, created_at=now,
                project_id=project["id"] if project else None,
            )
            return project if project is not None else entry

    def mutate(self, project_id: str, expected_revision: int, request_id: str, command: str,
               payload: Document, apply: Apply) -> Document:
        """Apply a trusted local domain command and its immutable records as one write."""
        _text(project_id, "project ID", 128)
        _revision(expected_revision)
        _text(request_id, "request ID", 128)
        _text(command, "command", 120)
        _object(payload)
        fingerprint = _digest(_object({"operation": "mutate", "project_id": project_id, "command": command,
                                       "expected_revision": expected_revision, "payload": payload}))
        with self._session(write=True) as conn:
            replay = self._replay(conn, request_id, fingerprint)
            if replay is not None:
                return replay
            project = self._project(conn, project_id)
            if project["revision"] != expected_revision:
                raise Conflict(f"stale revision {expected_revision}; current revision is {project['revision']}")
            updates, entries = apply(deepcopy(project), self._records(conn, project_id))
            if not isinstance(updates, dict) or set(updates) - {"title", "question", "stage", "status"}:
                raise LabError("invalid project update")
            if not isinstance(entries, list) or not 1 <= len(entries) <= 128:
                raise LabError("each mutation must append between 1 and 128 records")
            if "title" in updates:
                _text(updates["title"], "title", 200)
            if "question" in updates:
                _text(updates["question"], "question", 1000)
            if "stage" in updates and updates["stage"] not in _STAGES:
                raise LabError("unknown research stage")
            if "status" in updates and updates["status"] not in _STATUSES:
                raise LabError("unknown project status")
            project.update(updates, updated_at=datetime.now(UTC).isoformat(), revision=expected_revision + 1)
            self._save(conn, project, entries, request_id, fingerprint)
            return project

    # ---- Operator-reviewed research domains (schema v3) -------------------------------------

    @staticmethod
    def _allowed_domains(conn: sqlite3.Connection) -> tuple[str, ...]:
        rows = conn.execute("SELECT DISTINCT id FROM custom_domains ORDER BY id")
        return DOMAINS + tuple(row["id"] for row in rows if row["id"] not in DOMAINS)

    def allowed_domains(self) -> tuple[str, ...]:
        """Built-in domains followed by every operator-registered domain. Registrations are permanent."""
        with self._session() as conn:
            return self._allowed_domains(conn)

    def custom_domains(self) -> list[Document]:
        """Latest revision of each registered domain, verified against its digest."""
        with self._session() as conn:
            rows = conn.execute("""
                SELECT c.* FROM custom_domains c JOIN
                (SELECT id, MAX(revision) AS revision FROM custom_domains GROUP BY id) latest USING (id, revision)
                ORDER BY c.id
            """)
            return [{**_stored(row, "custom domain"), "revision": row["revision"], "sha256": row["sha256"],
                     "request_id": row["request_id"], "created_at": row["created_at"]} for row in rows]

    def register_domain(self, document: Document, *, request_id: str, expected_revision: int = 0) -> Document:
        """Append a validated domain revision. Callers validate scope with ``domains.validate_domain``."""
        _text(request_id, "request ID", 128)
        identifier = _text(document.get("id") if isinstance(document, dict) else None, "domain ID", 48)
        if identifier in DOMAINS:
            raise LabError("built-in domains cannot be redefined")
        if type(expected_revision) is not int or not 0 <= expected_revision < 2**63 - 1:
            raise LabError("expected domain revision must be a nonnegative integer")
        encoded = _object(document)
        fingerprint = _digest(_object({"operation": "register_domain", "document": document,
                                       "expected_revision": expected_revision}))
        with self._session(write=True) as conn:
            prior = conn.execute("SELECT * FROM custom_domains WHERE request_id=?", (request_id,)).fetchone()
            if prior is not None:
                if prior["fingerprint"] != fingerprint:
                    raise Conflict("request ID was already used for different input")
                return {**_stored(prior, "custom domain"), "revision": prior["revision"],
                        "sha256": prior["sha256"], "request_id": request_id, "created_at": prior["created_at"]}
            current = conn.execute("SELECT COALESCE(MAX(revision), 0) FROM custom_domains WHERE id=?",
                                   (identifier,)).fetchone()[0]
            if current != expected_revision:
                raise Conflict(f"domain {identifier!r} is at revision {current}; review the current revision")
            now = datetime.now(UTC).isoformat()
            conn.execute("INSERT INTO custom_domains VALUES (?,?,?,?,?,?,?)",
                         (identifier, current + 1, request_id, fingerprint, encoded, _digest(encoded), now))
            return {**document, "revision": current + 1, "sha256": _digest(encoded), "request_id": request_id,
                    "created_at": now}

    # ---- Local operator settings ------------------------------------------------------------

    def settings(self) -> Document:
        """Latest explicit settings (empty before the first save) and their revision."""
        with self._session() as conn:
            row = conn.execute("SELECT * FROM lab_settings ORDER BY revision DESC LIMIT 1").fetchone()
            if row is None:
                return {"revision": 0, "values": {}, "updated_at": None, "actor": None}
            stored = _stored(row, "settings")
            return {"revision": row["revision"], "values": stored["values"], "updated_at": row["created_at"],
                    "actor": stored["actor"]}

    def save_settings(
        self, values: Document, *, actor: str, request_id: str,
        expected_revision: int | None = None,
        merge: Callable[[Document], Document] | None = None,
    ) -> Document:
        """Append a settings revision. Values are validated by their owning package; secrets never belong here."""
        _text(actor, "actor", 120)
        _text(request_id, "request ID", 128)
        if expected_revision is not None and (type(expected_revision) is not int or not 0 <= expected_revision < 2**63 - 1):
            raise LabError("expected settings revision must be a nonnegative integer")
        fingerprint = _digest(_object({"operation": "save_settings", "updates": values, "actor": actor,
                                       "expected_revision": expected_revision}))
        with self._session(write=True) as conn:
            prior = conn.execute("SELECT * FROM lab_settings WHERE request_id=?", (request_id,)).fetchone()
            if prior is not None:
                if prior["fingerprint"] != fingerprint:
                    raise Conflict("request ID was already used for different input")
                stored = _stored(prior, "settings")
                return {"revision": prior["revision"], "values": stored["values"],
                        "updated_at": prior["created_at"], "actor": stored["actor"]}
            latest = conn.execute("SELECT * FROM lab_settings ORDER BY revision DESC LIMIT 1").fetchone()
            current = latest["revision"] if latest is not None else 0
            current_values = _stored(latest, "settings")["values"] if latest is not None else {}
            if expected_revision is not None and current != expected_revision:
                raise Conflict(f"settings are at revision {current}; reload before saving")
            merged = merge(current_values) if merge is not None else values
            document = {"values": merged, "actor": actor}
            encoded = _object(document)
            now = datetime.now(UTC).isoformat()
            conn.execute("INSERT INTO lab_settings VALUES (?,?,?,?,?,?)",
                         (current + 1, request_id, fingerprint, encoded, _digest(encoded), now))
            return {"revision": current + 1, "values": merged, "updated_at": now, "actor": actor}

    # ---- Model-synthesized discovery proposals ----------------------------------------------

    @staticmethod
    def _synthesis_rows(conn: sqlite3.Connection, request_id: str) -> dict[str, sqlite3.Row]:
        rows = conn.execute("SELECT * FROM synthesis_runs WHERE request_id=?", (request_id,))
        return {row["phase"]: row for row in rows}

    def reserve_synthesis(self, request_id: str, fingerprint: str, document: Document) -> Document | None:
        """Reserve a synthesis before dispatch. Return an existing run for an exact retry, else None."""
        _text(request_id, "request ID", 128)
        encoded = _object(document)
        with self._session(write=True) as conn:
            rows = self._synthesis_rows(conn, request_id)
            if rows:
                if rows["reserved"]["fingerprint"] != fingerprint:
                    raise Conflict("request ID was already used for different input")
                if "finished" in rows:
                    return _stored(rows["finished"], "synthesis run")
                reservation = _stored(rows["reserved"], "synthesis reservation")
                expires = reservation.get("expires_at")
                if isinstance(expires, str) and datetime.now(UTC) < datetime.fromisoformat(expires):
                    raise Conflict("this synthesis request is still running")
                now = datetime.now(UTC).isoformat()
                expired = {
                    **reservation, "status": "failed", "error_code": "reservation_expired",
                    "finished_at": now, "duration_ms": None,
                    "usage": {"input_tokens": None, "output_tokens": None, "cost_usd": None},
                    "response_model": None, "model_mismatch": False, "system_fingerprint": None,
                    "proposals": [], "rejected": [], "candidate_ids": [],
                }
                expired_encoded = _object(expired)
                conn.execute(
                    "INSERT INTO synthesis_runs (request_id, phase, fingerprint, document, sha256, created_at) "
                    "VALUES (?,?,?,?,?,?)",
                    (request_id, "finished", rows["reserved"]["fingerprint"], expired_encoded,
                     _digest(expired_encoded), now))
                return expired
            conn.execute(
                "INSERT INTO synthesis_runs (request_id, phase, fingerprint, document, sha256, created_at) "
                "VALUES (?,?,?,?,?,?)",
                (request_id, "reserved", fingerprint, encoded, _digest(encoded), datetime.now(UTC).isoformat()))
            return None

    def finish_synthesis(self, request_id: str, run: Document, candidates: list[Document]) -> Document:
        """Append the terminal receipt and its verified proposals in one transaction."""
        encoded = _object(run)
        now = datetime.now(UTC).isoformat()
        with self._session(write=True) as conn:
            rows = self._synthesis_rows(conn, request_id)
            if "reserved" not in rows:
                raise Missing("unknown synthesis reservation")
            if "finished" in rows:
                return _stored(rows["finished"], "synthesis run")
            for candidate in candidates:
                candidate_encoded = _object(candidate)
                conn.execute("INSERT INTO synthesized_candidates VALUES (?,?,?,?,?,?,?)",
                             (candidate["id"], candidate["domain"], candidate["snapshot_id"], request_id,
                              candidate_encoded, _digest(candidate_encoded), now))
            conn.execute(
                "INSERT INTO synthesis_runs (request_id, phase, fingerprint, document, sha256, created_at) "
                "VALUES (?,?,?,?,?,?)",
                (request_id, "finished", rows["reserved"]["fingerprint"], encoded, _digest(encoded), now))
            return run

    def synthesis_runs(self, limit: int = 50, *, domain: str | None = None) -> list[Document]:
        """Terminal synthesis receipts, newest first, including failures."""
        with self._session() as conn:
            if domain is None:
                rows = conn.execute(
                    "SELECT * FROM synthesis_runs WHERE phase='finished' ORDER BY sequence DESC LIMIT ?",
                    (limit,),
                )
            else:
                rows = conn.execute(
                    "SELECT * FROM synthesis_runs WHERE phase='finished' AND json_extract(document, '$.domain')=? "
                    "ORDER BY sequence DESC LIMIT ?",
                    (domain, limit),
                )
            return [_stored(row, "synthesis run") for row in rows]

    @staticmethod
    def _synthesized(conn: sqlite3.Connection, candidate_id: str) -> Document:
        row = conn.execute("SELECT * FROM synthesized_candidates WHERE id=?", (candidate_id,)).fetchone()
        if row is None:
            raise Missing("unknown synthesized candidate")
        return _stored(row, "synthesized candidate")

    def synthesized_candidate(self, candidate_id: str) -> Document:
        _text(candidate_id, "candidate ID", 128)
        with self._session() as conn:
            return self._synthesized(conn, candidate_id)

    def synthesized_candidates(self, domain: str | None = None) -> list[Document]:
        """Stored proposals, newest first, each verified against its digest."""
        with self._session() as conn:
            if domain is None:
                rows = conn.execute("SELECT * FROM synthesized_candidates ORDER BY created_at DESC, id")
            else:
                rows = conn.execute("SELECT * FROM synthesized_candidates WHERE domain=? ORDER BY created_at DESC, id",
                                    (domain,))
            return [_stored(row, "synthesized candidate") for row in rows]
