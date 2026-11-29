"""Private candidate journal and v1 acceptance backfill. Called under a store transaction."""
import hashlib
import json
import sqlite3


def fingerprint(candidate: dict, actor: str, rationale: str, decision: str, checks: dict | None,
                expected_revision: int) -> str:
    inputs = [candidate, actor, rationale, decision, checks, expected_revision]
    encoded = json.dumps(inputs, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(encoded.encode()).hexdigest()


def current_revision(conn: sqlite3.Connection, candidate_id: str) -> int:
    return conn.execute(
        "SELECT COALESCE(MAX(revision),0) FROM candidate_decisions WHERE candidate_id=?", (candidate_id,)
    ).fetchone()[0]


def append(conn: sqlite3.Connection, *, candidate: dict, revision: int, request_id: str,
           request_hash: str, actor: str, rationale: str, decision: str, checks: dict | None,
           created_at: str, project_id: str | None) -> dict:
    entry = {
        "candidate": candidate, "triage_revision": revision, "decision": decision,
        "actor": actor, "rationale": rationale, "checks": checks,
        "created_at": created_at, "project_id": project_id,
    }
    document = json.dumps(entry, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    conn.execute(
        "INSERT INTO candidate_decisions VALUES (?,?,?,?,?,?)",
        (candidate["id"], revision, request_id, request_hash, document, hashlib.sha256(document.encode()).hexdigest()),
    )
    return entry


def migrate_v2(conn: sqlite3.Connection) -> None:
    conn.execute("""CREATE TABLE candidate_decisions (
        candidate_id TEXT NOT NULL, revision INTEGER NOT NULL, request_id TEXT NOT NULL UNIQUE,
        fingerprint TEXT NOT NULL, document TEXT NOT NULL, sha256 TEXT NOT NULL,
        PRIMARY KEY (candidate_id, revision)
    )""")
    for operation in ("UPDATE", "DELETE"):
        conn.execute(
            f"CREATE TRIGGER forbid_candidate_decisions_{operation} BEFORE {operation} ON candidate_decisions "
            "BEGIN SELECT RAISE(ABORT, 'immutable lab record'); END"
        )
    rows = conn.execute("""
        SELECT s.document, r.request_id FROM snapshots s JOIN requests r USING (project_id, revision)
        JOIN records e USING (project_id, revision)
        WHERE s.revision=1 AND e.kind='project_created' ORDER BY e.sequence
    """)
    for row in rows:
        project = json.loads(row["document"])
        origin = project.get("origin")
        if not isinstance(origin, dict) or origin.get("kind") != "offline_candidate":
            continue
        if origin.get("decision") != "accepted_for_local_study":
            continue
        # Generic v1 project creation also allowed arbitrary operator metadata.
        # Only the complete acceptance envelope becomes a decision.
        candidate = origin.get("candidate")
        actor, rationale, checks = origin.get("reviewer"), origin.get("rationale"), origin.get("checks")
        if not (isinstance(candidate, dict) and isinstance(candidate.get("id"), str)
                and isinstance(candidate.get("sha256"), str) and isinstance(checks, dict)
                and isinstance(actor, str) and isinstance(rationale, str)):
            continue
        # v1 acceptance had no revision argument. Preserve exact retries even if there
        # were several independently opened projects for a single brief.
        digest = fingerprint(candidate, actor, rationale, "accepted", checks, 0)
        append(
            conn, candidate=candidate, revision=current_revision(conn, candidate["id"]) + 1,
            request_id=row["request_id"], request_hash=digest, actor=actor, rationale=rationale,
            decision="accepted", checks=checks, created_at=project["created_at"], project_id=project["id"],
        )
