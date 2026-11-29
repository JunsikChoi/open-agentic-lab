"""Operator-triggered, single-page Crossref lookup. Reading cached data is offline."""
from __future__ import annotations

import hashlib
import http.client
import json
import os
import re
import sqlite3
import stat
import time
import unicodedata
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlencode

from packages.research_core.store import Conflict, LabError, Missing, Store

QUERIES = {
    "hydrology": "observed daily river discharge out-of-basin benchmark",
    "observational_astronomy": "periodic variable star photometry independent survey validation",
    "climate_science": "urban air temperature satellite surface temperature comparison",
    "environmental_monitoring": "urban in-situ temperature station observational comparison",
    "energy_data": "building load forecasting held-out building benchmark",
}
_APPLICATION_ID = 0x4F414D  # OAM, distinct from the research journal.
_SCHEMA_VERSION = 1
_ATTEMPTS_SCHEMA = """CREATE TABLE attempts (
    revision INTEGER PRIMARY KEY, domain TEXT NOT NULL, query TEXT NOT NULL,
    finished INTEGER NOT NULL, retry_at INTEGER NOT NULL, error TEXT,
    response_sha256 TEXT, items TEXT, skipped INTEGER
)"""
_HOST = "api.crossref.org"
_MAX_BYTES = 65_536
_ROWS = 5
_COOLDOWN = 60
_STALE_AFTER = 86_400
_MAX_TIMESTAMP = 253402300799  # Last second representable by datetime.
_DOI = re.compile(r"10\.[0-9]{4,9}/[-._;()/:a-z0-9]+", re.ASCII)


class _LookupFailure(Exception):
    """Safe error code and server backoff information without untrusted response text."""

    def __init__(self, code: str, delay: int = _COOLDOWN):
        super().__init__(code)
        self.code = code
        self.delay = delay


def _query(domain: str, store: Store | None = None) -> str:
    """The fixed public phrase of a built-in domain, or a registered custom domain's default query."""
    if isinstance(domain, str) and domain in QUERIES:
        return QUERIES[domain]
    if store is not None and isinstance(domain, str):
        custom = next((item for item in store.custom_domains() if item["id"] == domain), None)
        if custom is not None:
            return custom["default_query"]
    raise LabError("choose a reviewed metadata search domain")


def _retry_delay(value: str | None) -> int:
    fallback = 15 * 60
    if value is None:
        return fallback
    if value.isascii() and value.isdigit():
        return max(fallback, int(value)) if len(value) < 13 else _MAX_TIMESTAMP
    try:
        date = parsedate_to_datetime(value)
        return max(fallback, int(date.timestamp() - time.time()) + 1)
    except (TypeError, ValueError, OverflowError):
        return fallback


def _fetch(query: str) -> bytes:
    params = urlencode({"query.bibliographic": query, "rows": _ROWS, "select": "DOI,title,published"})
    headers = {"Accept": "application/json", "Accept-Encoding": "identity", "User-Agent": "OpenAgenticLab/0.1"}
    # Direct TLS connection with system trust, no redirects, local proxy settings or credentials.
    with closing(http.client.HTTPSConnection(_HOST, timeout=5)) as conn:
        deadline = time.monotonic() + 10
        conn.request("GET", "/works?" + params, headers=headers)
        with conn.getresponse() as response:
            if response.status == 429:
                raise _LookupFailure("rate_limited", _retry_delay(response.getheader("Retry-After")))
            if 300 <= response.status < 400:
                raise _LookupFailure("redirect_refused")
            if response.status != 200:
                raise _LookupFailure(f"http_{response.status}")
            length = response.getheader("Content-Length")
            if length is not None and (not length.isascii() or not length.isdigit() or len(length) > 10):
                raise _LookupFailure("invalid_response")
            if length is not None and int(length) > _MAX_BYTES:
                raise _LookupFailure("response_too_large")
            if response.getheader("Content-Encoding", "identity").lower() != "identity":
                raise _LookupFailure("invalid_response")
            body = bytearray()
            while len(body) <= _MAX_BYTES:
                if time.monotonic() >= deadline:
                    raise _LookupFailure("timed_out")
                chunk = response.read1(min(8192, _MAX_BYTES + 1 - len(body)))
                if not chunk:
                    if length is not None and len(body) != int(length):
                        raise _LookupFailure("invalid_response")
                    return bytes(body)
                body.extend(chunk)
            raise _LookupFailure("response_too_large")


def _items(raw: bytes) -> tuple[list[dict], int]:
    if len(raw) > _MAX_BYTES:
        raise _LookupFailure("response_too_large")
    try:
        result = json.loads(raw)
        if result["status"] != "ok" or result["message-type"] != "work-list":
            raise _LookupFailure("invalid_response")
        rows = result["message"]["items"]
    except (ValueError, KeyError, TypeError, RecursionError) as exc:
        raise _LookupFailure("invalid_response") from exc
    if not isinstance(rows, list) or len(rows) > _ROWS:
        raise _LookupFailure("invalid_response")
    items = {}
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("DOI"), str):
            continue
        doi = row["DOI"].strip().lower().removeprefix("https://doi.org/").removeprefix("doi:").strip()
        if len(doi) > 255 or not _DOI.fullmatch(doi) or doi in items:
            continue
        titles = row.get("title")
        title = None
        if isinstance(titles, list) and titles and isinstance(titles[0], str):
            clean = "".join(c for c in titles[0] if not unicodedata.category(c).startswith("C"))
            title = " ".join(clean.split())[:500] or None
        published = row.get("published")
        parts = published.get("date-parts") if isinstance(published, dict) else None
        year = None
        if isinstance(parts, list) and parts and isinstance(parts[0], list) and parts[0]:
            value = parts[0][0]
            if type(value) is int and 1000 <= value <= 9999:
                year = value
        items[doi] = {"doi": doi, "title": title, "year": year}
    if rows and not items:
        raise _LookupFailure("no_usable_identifiers")
    return list(items.values()), len(rows) - len(items)


def _stamp(timestamp: int | None) -> str | None:
    return datetime.fromtimestamp(timestamp, UTC).isoformat() if timestamp is not None else None


def _open_schema(conn: sqlite3.Connection, write: bool) -> bool:
    """Check identity under lock; return False for an empty read-only cache."""
    application = conn.execute("PRAGMA application_id").fetchone()[0]
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if application == _APPLICATION_ID and version == _SCHEMA_VERSION:
        return True
    if application not in (0, _APPLICATION_ID):
        raise LabError("foreign metadata cache database")
    if version > _SCHEMA_VERSION:
        raise LabError(f"metadata cache schema {version} is newer than supported version {_SCHEMA_VERSION}")
    if application or version:
        raise LabError("unrecognized metadata cache identity or schema version")

    # Early development caches contained exactly this table, with no other objects.
    # Compare the original DDL so an unrelated or extended cache is left untouched.
    objects = conn.execute("SELECT type, name, sql FROM sqlite_master LIMIT 2").fetchall()
    if objects:
        obj = objects[0]
        if (len(objects) != 1 or obj["type"] != "table" or obj["name"] != "attempts"
                or obj["sql"].lower().split() != _ATTEMPTS_SCHEMA.lower().split()):
            raise LabError("unrecognized headerless metadata cache")
    if not write:
        return bool(objects)
    if not objects:
        conn.execute(_ATTEMPTS_SCHEMA)
    for action in ("UPDATE", "DELETE"):
        conn.execute(f"CREATE TRIGGER forbid_attempt_{action} BEFORE {action} ON attempts "
                     "BEGIN SELECT RAISE(ABORT, 'immutable metadata attempt'); END")
    conn.execute(f"PRAGMA application_id = {_APPLICATION_ID}")
    conn.execute(f"PRAGMA user_version = {_SCHEMA_VERSION}")
    return True


class MetadataLookup:
    """Small versioned private cache. Only refresh() initiates a network read."""

    def __init__(self, store: Store):
        self._store = store
        self._path: Path = store.directory / "crossref-v1.sqlite3"

    @contextmanager
    def _connection(self, *, write: bool):
        if not write and not self._path.exists():
            yield None
            return
        if self._path.is_symlink():
            raise LabError("invalid metadata cache file")
        if write:
            fd = os.open(self._path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
            os.close(fd)
        info = self._path.stat()
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or info.st_uid != os.getuid() or info.st_mode & 0o077):
            raise LabError("invalid or non-private metadata cache file")
        with closing(sqlite3.connect(self._path.as_uri() + ("?mode=rw" if write else "?mode=ro"),
                                     timeout=1, uri=True, isolation_level=None)) as conn:
            conn.row_factory = sqlite3.Row
            try:
                conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                initialized = _open_schema(conn, write)
                yield conn if initialized else None
                conn.commit()
            except sqlite3.OperationalError as err:
                conn.rollback()
                if err.sqlite_errorcode in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                    raise Conflict("a metadata refresh is already active") from err
                raise
            except sqlite3.DatabaseError as err:
                conn.rollback()
                raise LabError("metadata cache is unreadable or damaged") from err
            except BaseException:
                conn.rollback()
                raise

    def cached(self, domain: str) -> dict:
        """Return the last successful snapshot, freshness and last attempt, without a network call."""
        query = _query(domain, self._store)
        with self._connection(write=False) as conn:
            return self._summary(conn, domain, query)

    @staticmethod
    def _summary(conn: sqlite3.Connection | None, domain: str, requested: str) -> dict:
        success = latest = next_refresh = None
        if conn is not None:
            success = conn.execute("SELECT * FROM attempts WHERE domain=? AND error IS NULL ORDER BY revision DESC LIMIT 1",
                                   (domain,)).fetchone()
            latest = conn.execute("SELECT * FROM attempts WHERE domain=? ORDER BY revision DESC LIMIT 1",
                                  (domain,)).fetchone()
            next_refresh = conn.execute("SELECT MAX(retry_at) FROM attempts").fetchone()[0]
        status = "empty"
        if success:
            stale = latest["error"] or success["query"] != requested or time.time() - success["finished"] >= _STALE_AFTER
            status = "stale" if stale else "fresh"
        elif latest:
            status = "unavailable"
        return {"source": "Crossref", "domain": domain, "query": success["query"] if success else requested,
                "requested_query": requested, "status": status,
                "snapshot_revision": success["revision"] if success else None,
                "fetched_at": _stamp(success["finished"]) if success else None,
                "items": json.loads(success["items"]) if success else [],
                "skipped": success["skipped"] if success else None,
                "response_sha256": success["response_sha256"] if success else None,
                "last_error": latest["error"] if latest else None,
                "last_attempt_at": _stamp(latest["finished"]) if latest else None,
                "next_refresh_at": _stamp(next_refresh), "novelty": "unverified"}

    def refresh(self, domain: str) -> dict:
        """Fetch a single fixed page on operator request. Persist failures and never auto-retry."""
        query = _query(domain, self._store)
        with self._connection(write=True) as conn:
            retry_at = conn.execute("SELECT MAX(retry_at) FROM attempts").fetchone()[0]
            if retry_at is not None and time.time() < retry_at:
                raise Conflict(f"metadata refresh is on cooldown until {_stamp(retry_at)}")
            error = digest = encoded = skipped = None
            delay = _COOLDOWN
            try:
                raw = _fetch(query)
                items, skipped = _items(raw)
                encoded = json.dumps(items, ensure_ascii=False, separators=(",", ":"))
                digest = hashlib.sha256(raw).hexdigest()
            except _LookupFailure as exc:
                error, delay = exc.code, exc.delay
            except TimeoutError:
                error = "timed_out"
            except (OSError, http.client.HTTPException):
                error = "network_error"
            finished = int(time.time())
            retry_at = min(_MAX_TIMESTAMP, finished + delay)
            conn.execute("""INSERT INTO attempts (domain,query,finished,retry_at,error,response_sha256,items,skipped)
                            VALUES (?,?,?,?,?,?,?,?)""", (domain, query, finished, retry_at, error, digest, encoded, skipped))
            return self._summary(conn, domain, query)

    def snapshot(self, domain: str, revision: int) -> dict:
        """Inspect the normalized bibliographic metadata as seen in one successful revision."""
        _query(domain, self._store)
        if type(revision) is not int or not 1 <= revision < 2**63:
            raise LabError("metadata revision must be a positive integer")
        with self._connection(write=False) as conn:
            row = None
            if conn is not None:
                row = conn.execute("SELECT * FROM attempts WHERE domain=? AND revision=? AND error IS NULL",
                                   (domain, revision)).fetchone()
            if row is None:
                raise Missing("unknown metadata snapshot")
            return {"source": "Crossref", "domain": domain, "query": row["query"], "snapshot_revision": revision,
                    "fetched_at": _stamp(row["finished"]), "items": json.loads(row["items"]),
                    "skipped": row["skipped"], "response_sha256": row["response_sha256"], "novelty": "unverified"}
