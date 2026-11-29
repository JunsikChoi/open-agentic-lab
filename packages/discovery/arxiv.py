"""Operator-triggered, bounded arXiv paper retrieval with an immutable private cache.

``ArxivLookup.search`` sends one public query to the arXiv Atom API and records the normalized
result, or the failure, as a new immutable snapshot. Every other method reads the private cache and
never touches the network. Retrieved titles and abstracts are untrusted reference text: they are
bibliographic metadata awaiting human verification, not evidence and never instructions.
"""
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
import xml.etree.ElementTree as ET
from collections.abc import Callable
from contextlib import closing, contextmanager
from datetime import UTC, date, datetime
from pathlib import Path
from urllib.parse import urlencode
from uuid import uuid4

from packages.research_core import domains
from packages.research_core.store import Conflict, LabError, Missing, Store

HOST = "export.arxiv.org"
PATH = "/api/query"
MAX_BYTES = 512 * 1024
DEFAULT_RESULTS = 10
MAX_RESULTS = 25
COOLDOWN_SECONDS = 10
TIMEOUT_SECONDS = 10  # TCP/TLS connect
READ_TIMEOUT_SECONDS = 45  # The arXiv API often takes 10+ s before the first byte.
TOTAL_SECONDS = 60
MAX_QUERY_CHARS = 300
SORTS = {
    "relevance": ("relevance", "descending"),
    "submitted": ("submittedDate", "descending"),
    "updated": ("lastUpdatedDate", "descending"),
}
_APPLICATION_ID = 0x4F4158  # OAX: distinct from the lab journal and the Crossref cache.
_SCHEMA_VERSION = 1
_MAX_TIMESTAMP = 253402300799
_ATOM = "{http://www.w3.org/2005/Atom}"
_ARXIV = "{http://arxiv.org/schemas/atom}"
_OPENSEARCH = "{http://a9.com/-/spec/opensearch/1.1/}"
_ID = re.compile(r"(?:arxiv:)?(\d{4}\.\d{4,5}|[a-z][a-z-]*(?:\.[A-Z]{2})?/\d{7})(v\d{1,3})?", re.IGNORECASE)
_ENTRY_ID = re.compile(r"https?://arxiv\.org/abs/(\d{4}\.\d{4,5}|[a-z][a-z-]*(?:\.[A-Z]{2})?/\d{7})(v\d{1,3})?")
_FORBIDDEN_XML = re.compile(r"<!\s*(DOCTYPE|ENTITY|ELEMENT|ATTLIST)", re.IGNORECASE)
_SCHEMA = (
    """CREATE TABLE snapshots (
        sequence INTEGER PRIMARY KEY, snapshot_id TEXT NOT NULL UNIQUE, domain TEXT NOT NULL,
        query TEXT NOT NULL, search_query TEXT NOT NULL, categories TEXT NOT NULL, max_results INTEGER NOT NULL,
        sort TEXT NOT NULL, fetched_at TEXT NOT NULL, fetched_epoch INTEGER NOT NULL, retry_at INTEGER NOT NULL,
        response_sha256 TEXT, papers TEXT, paper_count INTEGER NOT NULL, total_results INTEGER,
        skipped INTEGER, error TEXT, sha256 TEXT
    )""",
    "CREATE INDEX snapshots_by_domain ON snapshots(domain, sequence)",
)

Transport = Callable[[str], bytes]


class ArxivFailure(Exception):
    """Safe error code with backoff, never carrying untrusted response text."""

    def __init__(self, code: str, delay: int = COOLDOWN_SECONDS):
        super().__init__(code)
        self.code = code
        self.delay = delay


def normalize_id(value: object) -> tuple[str, str | None] | None:
    """Return (base ID, version) for an arXiv identifier such as ``arXiv:2301.08243v3``."""
    if not isinstance(value, str) or len(value) > 64:
        return None
    match = _ID.fullmatch(value.strip())
    if match is None:
        return None
    base = match.group(1)
    if "/" in base:
        archive, number = base.split("/", 1)
        if "." in archive:
            prefix, sub = archive.split(".", 1)
            base = f"{prefix.lower()}.{sub.upper()}/{number}"
        else:
            base = f"{archive.lower()}/{number}"
    return base, (match.group(2).lower() if match.group(2) else None)


def _clean(value: object, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    text = "".join(c if not unicodedata.category(c).startswith("C") else " " for c in value)
    text = " ".join(text.split())
    return text[:limit] or None


def _format_term(token: str) -> str | None:
    phrase = token.startswith('"') and token.endswith('"') and len(token) > 2
    words = [re.sub(r"[^\w.+-]", "", word) for word in token.strip('"').split()]
    words = [word for word in words if word]
    if not words:
        return None
    return f'all:"{" ".join(words)}"' if phrase or len(words) > 1 else f"all:{words[0]}"


def build_search_query(query: str, categories: list[str]) -> str:
    """Translate free text into arXiv query syntax. Upper-case AND / OR / ANDNOT act as operators;
    adjacent terms are combined with AND and each OR alternative is grouped."""
    groups: list[list[str]] = [[]]
    pending = "AND"
    for token in re.findall(r'"[^"]{1,120}"|\S+', query)[:40]:
        if token == "OR":
            if groups[-1]:
                groups.append([])
            pending = "AND"
            continue
        if token in ("AND", "ANDNOT"):
            pending = token
            continue
        term = _format_term(token)
        if term is None:
            continue
        groups[-1].append(term if not groups[-1] else f"{pending} {term}")
        pending = "AND"
    groups = [group for group in groups if group]
    if not groups:
        raise LabError("the query has no searchable terms")
    if len(groups) == 1:
        expression, compound = " ".join(groups[0]), len(groups[0]) > 1
    else:
        expression = " OR ".join(f"({' '.join(group)})" if len(group) > 1 else group[0] for group in groups)
        compound = True
    if categories:
        scope = " OR ".join(f"cat:{code}" for code in categories)
        scope = f"({scope})" if len(categories) > 1 else scope
        expression = f"{scope} AND ({expression})" if compound else f"{scope} AND {expression}"
    return expression


MAX_RETRY_DELAY = 3600


def _retry_delay(value: str | None) -> int:
    fallback = 5 * 60
    if value is not None and value.isascii() and value.isdigit() and len(value) < 8:
        return min(MAX_RETRY_DELAY, max(fallback, int(value)))
    return fallback


def https_transport(path: str) -> bytes:
    """One direct TLS GET to export.arxiv.org with system trust; no proxy, redirect or credentials."""
    headers = {"Accept": "application/atom+xml", "Accept-Encoding": "identity",
               "User-Agent": "OpenAgenticLab/0.1 (local research lab; operator-triggered)"}
    with closing(http.client.HTTPSConnection(HOST, timeout=TIMEOUT_SECONDS)) as conn:
        deadline = time.monotonic() + TOTAL_SECONDS
        conn.connect()
        conn.sock.settimeout(READ_TIMEOUT_SECONDS)
        conn.request("GET", path, headers=headers)
        with conn.getresponse() as response:
            if response.status in (429, 503):
                raise ArxivFailure("rate_limited", _retry_delay(response.getheader("Retry-After")))
            if 300 <= response.status < 400:
                raise ArxivFailure("redirect_refused")
            if response.status != 200:
                raise ArxivFailure(f"http_{response.status}")
            length = response.getheader("Content-Length")
            if length is not None and (not length.isascii() or not length.isdigit() or len(length) > 10):
                raise ArxivFailure("invalid_response")
            if length is not None and int(length) > MAX_BYTES:
                raise ArxivFailure("response_too_large")
            if response.getheader("Content-Encoding", "identity").lower() != "identity":
                raise ArxivFailure("invalid_response")
            body = bytearray()
            while len(body) <= MAX_BYTES:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise ArxivFailure("timed_out")
                if conn.sock is not None:
                    conn.sock.settimeout(max(0.1, min(READ_TIMEOUT_SECONDS, remaining)))
                chunk = response.read1(min(16384, MAX_BYTES + 1 - len(body)))
                if not chunk:
                    return bytes(body)
                body.extend(chunk)
            raise ArxivFailure("response_too_large")


def _date(value: object) -> str | None:
    text = _clean(value, 40)
    if text is None or not re.match(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", text):
        return None
    try:
        return date.fromisoformat(text[:10]).isoformat()
    except ValueError:
        return None


def _paper(entry: ET.Element) -> dict | None:
    raw_id = (entry.findtext(f"{_ATOM}id") or "").strip()
    match = _ENTRY_ID.fullmatch(raw_id)
    if match is None:
        return None
    base, version = match.group(1), match.group(2)
    title = _clean(entry.findtext(f"{_ATOM}title"), 500)
    if title is None:
        return None
    names = [_clean(author.findtext(f"{_ATOM}name"), 200) for author in entry.findall(f"{_ATOM}author")]
    names = [name for name in names if name]
    primary = entry.find(f"{_ARXIV}primary_category")
    terms = [primary.get("term")] if primary is not None else []
    terms += [item.get("term") for item in entry.findall(f"{_ATOM}category")]
    categories: list[str] = []
    for term in terms:
        if isinstance(term, str) and domains.CATEGORY_PATTERN.fullmatch(term) and term not in categories:
            categories.append(term)
    exact = base + (version or "")
    return {
        "arxiv_id": base, "version": version, "title": title,
        "authors": names[:50], "author_count": len(names),
        "published": _date(entry.findtext(f"{_ATOM}published")),
        "updated": _date(entry.findtext(f"{_ATOM}updated")),
        "summary": _clean(entry.findtext(f"{_ATOM}summary"), 5000) or "",
        "categories": categories[:16],
        "url": f"https://arxiv.org/abs/{exact}", "pdf_url": f"https://arxiv.org/pdf/{exact}",
    }


def parse_feed(raw: bytes, max_results: int) -> tuple[list[dict], int | None, int]:
    """Parse an Atom response strictly. Return (papers, reported total, skipped entries)."""
    if len(raw) > MAX_BYTES:
        raise ArxivFailure("response_too_large")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ArxivFailure("invalid_response") from exc
    # Refuse DTDs and entity declarations before the parser sees them (XXE, entity expansion).
    if _FORBIDDEN_XML.search(text):
        raise ArxivFailure("forbidden_xml")
    try:
        root = ET.fromstring(text)
    except (ET.ParseError, ValueError, RecursionError) as exc:
        raise ArxivFailure("invalid_response") from exc
    if root.tag != f"{_ATOM}feed":
        raise ArxivFailure("invalid_response")
    entries = root.findall(f"{_ATOM}entry")
    if any((entry.findtext(f"{_ATOM}id") or "").strip().startswith("http://arxiv.org/api/errors")
           for entry in entries):
        raise ArxivFailure("api_error")
    if len(entries) > max_results:
        raise ArxivFailure("invalid_response")
    total_text = (root.findtext(f"{_OPENSEARCH}totalResults") or "").strip()
    total = int(total_text) if total_text.isascii() and total_text.isdigit() and len(total_text) < 12 else None
    papers: dict[str, dict] = {}
    for entry in entries:
        paper = _paper(entry)
        if paper is not None and paper["arxiv_id"] not in papers:
            papers[paper["arxiv_id"]] = paper
    if entries and not papers:
        raise ArxivFailure("no_usable_records")
    return list(papers.values()), total, len(entries) - len(papers)


def _digest(value: object) -> str:
    encoded = json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(encoded.encode()).hexdigest()


def _stamp(epoch: int) -> str:
    return datetime.fromtimestamp(epoch, UTC).isoformat()


class ArxivLookup:
    """Private, append-only arXiv snapshot cache. Only ``search`` performs a network request."""

    def __init__(self, store: Store, *, transport: Transport | None = None,
                 clock: Callable[[], float] | None = None, cooldown_seconds: int = COOLDOWN_SECONDS):
        self._store = store
        self._path: Path = store.directory / "arxiv-v1.sqlite3"
        self._transport = transport or https_transport
        self._clock = clock or time.time
        self._cooldown = cooldown_seconds

    @contextmanager
    def _connection(self, *, write: bool):
        if not write and not self._path.exists():
            yield None
            return
        if self._path.is_symlink():
            raise LabError("invalid arXiv cache file")
        if write:
            os.close(os.open(self._path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600))
        info = self._path.stat()
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or info.st_uid != os.getuid() or info.st_mode & 0o077):
            raise LabError("invalid or non-private arXiv cache file")
        with closing(sqlite3.connect(self._path.as_uri() + ("?mode=rw" if write else "?mode=ro"),
                                     timeout=1, uri=True, isolation_level=None)) as conn:
            conn.row_factory = sqlite3.Row
            try:
                conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                ready = self._open_schema(conn, write)
                yield conn if ready else None
                conn.commit()
            except sqlite3.OperationalError as err:
                conn.rollback()
                if err.sqlite_errorcode in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                    raise Conflict("an arXiv search is already active") from err
                raise
            except sqlite3.DatabaseError as err:
                conn.rollback()
                raise LabError("arXiv cache is unreadable or damaged") from err
            except BaseException:
                conn.rollback()
                raise

    @staticmethod
    def _open_schema(conn: sqlite3.Connection, write: bool) -> bool:
        application = conn.execute("PRAGMA application_id").fetchone()[0]
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if application == _APPLICATION_ID and version == _SCHEMA_VERSION:
            return True
        if application not in (0, _APPLICATION_ID):
            raise LabError("foreign arXiv cache database")
        if version > _SCHEMA_VERSION:
            raise LabError(f"arXiv cache schema {version} is newer than supported version {_SCHEMA_VERSION}")
        if application or version or conn.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone():
            raise LabError("unrecognized arXiv cache database")
        if not write:
            return False
        for statement in _SCHEMA:
            conn.execute(statement)
        for action in ("UPDATE", "DELETE"):
            conn.execute(f"CREATE TRIGGER forbid_snapshot_{action} BEFORE {action} ON snapshots "
                         "BEGIN SELECT RAISE(ABORT, 'immutable arXiv snapshot'); END")
        conn.execute(f"PRAGMA application_id = {_APPLICATION_ID}")
        conn.execute(f"PRAGMA user_version = {_SCHEMA_VERSION}")
        return True

    @staticmethod
    def _row(row: sqlite3.Row, next_fetch: int | None = None) -> dict:
        papers = json.loads(row["papers"]) if row["papers"] else []
        if row["sha256"] is not None and _digest(papers) != row["sha256"]:
            raise LabError(f"arXiv snapshot digest mismatch for {row['snapshot_id']}")
        result = {
            "snapshot_id": row["snapshot_id"], "source": "arXiv", "domain": row["domain"], "query": row["query"],
            "search_query": row["search_query"], "categories": json.loads(row["categories"]),
            "max_results": row["max_results"], "sort": row["sort"], "fetched_at": row["fetched_at"],
            "status": "failed" if row["error"] else "ok", "error": row["error"],
            "response_sha256": row["response_sha256"], "sha256": row["sha256"],
            "paper_count": row["paper_count"], "total_results": row["total_results"], "skipped": row["skipped"],
            "papers": papers, "verification": "unverified_metadata",
        }
        if next_fetch is not None:
            result["next_fetch_at"] = _stamp(next_fetch)
        return result

    def search(self, domain: str, query: str | None = None, *, max_results: int = DEFAULT_RESULTS,
               categories: list[str] | None = None, sort: str = "relevance") -> dict:
        """Perform one bounded live fetch on explicit operator request and store it immutably."""
        definition = domains.resolve(self._store, domain)
        if query is None or (isinstance(query, str) and not query.strip()):
            query = definition["default_query"]
        if not isinstance(query, str) or len(query) > MAX_QUERY_CHARS:
            raise LabError(f"query must be text of at most {MAX_QUERY_CHARS} characters")
        query = " ".join(query.split())
        domains.check_benign(query, subject="This search query")
        if type(max_results) is not int or not 1 <= max_results <= MAX_RESULTS:
            raise LabError(f"max_results must be an integer from 1 to {MAX_RESULTS}")
        if sort not in SORTS:
            raise LabError("sort must be one of: " + ", ".join(SORTS))
        scope = definition["arxiv_categories"] if categories is None else domains.validate_categories(categories)
        search_query = build_search_query(query, scope)
        domains.check_benign(re.sub(r"\b(?:all|cat):", " ", search_query), subject="This search query")
        sort_by, order = SORTS[sort]
        path = PATH + "?" + urlencode({"search_query": search_query, "start": 0, "max_results": max_results,
                                       "sortBy": sort_by, "sortOrder": order})
        with self._connection(write=True) as conn:
            now = int(self._clock())
            retry_at = conn.execute("SELECT MAX(retry_at) FROM snapshots").fetchone()[0]
            if retry_at is not None and now < retry_at:
                raise Conflict(f"arXiv search is cooling down until {_stamp(retry_at)} (polite rate limit)")
            papers = total = skipped = digest = error = None
            delay = self._cooldown
            try:
                raw = self._transport(path)
                if not isinstance(raw, bytes):
                    raise ArxivFailure("invalid_response")
                papers, total, skipped = parse_feed(raw, max_results)
                digest = hashlib.sha256(raw).hexdigest()
            except ArxivFailure as exc:
                error, delay = exc.code, max(self._cooldown, exc.delay)
            except TimeoutError:
                error = "timed_out"
            except (OSError, http.client.HTTPException):
                error = "network_error"
            finished = int(self._clock())
            snapshot_id = f"arxiv-{uuid4().hex[:16]}"
            encoded = json.dumps(papers, sort_keys=True, ensure_ascii=False, separators=(",", ":")) if papers is not None else None
            conn.execute(
                """INSERT INTO snapshots (snapshot_id, domain, query, search_query, categories, max_results, sort,
                   fetched_at, fetched_epoch, retry_at, response_sha256, papers, paper_count, total_results,
                   skipped, error, sha256) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (snapshot_id, domain, query, search_query, json.dumps(scope), max_results, sort, _stamp(finished),
                 finished, min(_MAX_TIMESTAMP, finished + delay), digest, encoded, len(papers or []), total,
                 skipped, error, _digest(papers) if papers is not None else None))
            row = conn.execute("SELECT * FROM snapshots WHERE snapshot_id=?", (snapshot_id,)).fetchone()
            return self._row(row, min(_MAX_TIMESTAMP, finished + delay))

    def snapshots(self, domain: str | None = None, *, limit: int = 20) -> list[dict]:
        """Cached snapshots, newest first, including failed attempts. Never performs a network call."""
        if domain is not None and domain not in self._store.allowed_domains():
            raise LabError("unsupported research domain")
        if type(limit) is not int or not 1 <= limit <= 200:
            raise LabError("limit must be an integer from 1 to 200")
        with self._connection(write=False) as conn:
            if conn is None:
                return []
            if domain is None:
                rows = conn.execute("SELECT * FROM snapshots ORDER BY sequence DESC LIMIT ?", (limit,))
            else:
                rows = conn.execute("SELECT * FROM snapshots WHERE domain=? ORDER BY sequence DESC LIMIT ?",
                                    (domain, limit))
            return [self._row(row) for row in rows]

    def snapshot(self, snapshot_id: str) -> dict:
        """One cached snapshot by ID. Never performs a network call."""
        if not isinstance(snapshot_id, str) or not re.fullmatch(r"arxiv-[0-9a-f]{16}", snapshot_id):
            raise Missing("unknown arXiv snapshot")
        with self._connection(write=False) as conn:
            row = None
            if conn is not None:
                row = conn.execute("SELECT * FROM snapshots WHERE snapshot_id=?", (snapshot_id,)).fetchone()
            if row is None:
                raise Missing("unknown arXiv snapshot")
            return self._row(row)
