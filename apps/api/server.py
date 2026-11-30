"""Loopback-only HTTP API and interactive local workbench server."""
from __future__ import annotations

import json
import mimetypes
import re
import secrets
import sqlite3
from functools import partial
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from apps.cli.__main__ import save_bundle
from packages.discovery import accept, candidates, interchange, synthesis, triage
from packages.discovery.arxiv import ArxivLookup
from packages.discovery.metadata import MetadataLookup
from packages.evaluation import run_suite
from packages.providers import settings, suggest
from packages.research_core import domains, workflow
from packages.research_core.store import DOMAINS, Conflict, LabError, Missing, Store
from packages.research_core.workbench import (
    activity_feed,
    enriched_candidates,
    lab_summary,
    project_workbench,
    review_queue,
)
from packages.research_core.workspace import workspace_snapshot
from workers.camels_kr import PilotError
from workers.variable_stars import PilotError as VariableStarsPilotError

STATIC_ROOT = Path(__file__).resolve().parents[1] / "dashboard" / "static"
MAX_BODY_BYTES = 256 * 1024

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".json": "application/json; charset=utf-8",
    ".woff2": "font/woff2",
}


class BadRequest(ValueError):
    """A safe client-facing error produced by request parsing."""


def parameters(raw: str, allowed: tuple[str, ...]) -> dict[str, str]:
    try:
        values = parse_qs(raw, keep_blank_values=True, strict_parsing=True, max_num_fields=8)
    except ValueError as exc:
        raise BadRequest("Invalid query string.") from exc
    if any(key not in allowed or len(items) != 1 or len(items[0]) > 160 for key, items in values.items()):
        raise BadRequest("Unexpected query parameter, duplicate value or excessively long filter.")
    return {key: items[0] for key, items in values.items()}


def integer(value: str, low: int, high: int) -> int:
    if not re.fullmatch(r"[0-9]{1,10}", value) or not low <= int(value) <= high:
        raise BadRequest(f"Expected an integer from {low} to {high}.")
    return int(value)


def list_page(items: list[dict], options: dict[str, str]) -> dict:
    limit = integer(options.get("limit", "25"), 1, 100)
    cursor = options.get("cursor")
    start = 0
    if cursor:
        start = next((i + 1 for i, item in enumerate(items) if item["id"] == cursor), -1)
        if start < 0:
            raise BadRequest("Unknown cursor for this list.")
    visible = items[start:start + limit]
    after = visible[-1]["id"] if start + len(visible) < len(items) else None
    return {"items": visible, "nextCursor": after}


class LabHandler(BaseHTTPRequestHandler):
    timeout = 15
    server_version = "OpenAgenticLab"
    sys_version = ""

    def __init__(self, *args, store: Store, csrf_token: str | None = None, **kwargs):
        self.store = store
        self.csrf_token = csrf_token
        super().__init__(*args, **kwargs)

    def _token(self) -> str:
        if self.csrf_token:
            return self.csrf_token
        token = getattr(self.server, "csrf_token", None)
        if not token:
            token = secrets.token_hex(32)
            try:
                self.server.csrf_token = token
            except AttributeError:
                pass
        return token

    def log_message(self, format, *args):
        # Request URLs can contain private study keywords.
        pass

    def respond(self, status: int, mime: str, body: bytes, *, immutable_asset: bool = False) -> None:
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "public, max-age=31536000, immutable" if immutable_asset else "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; "
            "form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        )
        if status == HTTPStatus.METHOD_NOT_ALLOWED:
            self.send_header("Allow", "GET, HEAD, POST")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, value: object, status: int = 200) -> None:
        self.respond(status, "application/json; charset=utf-8", json.dumps(value, ensure_ascii=False).encode())

    def trusted_request(self, *, write: bool = False) -> bool:
        port = self.server.server_port
        suffix = "" if port == 80 else f":{port}"
        hosts = {f"localhost{suffix}", f"127.0.0.1{suffix}"}
        if port == 80:
            hosts.update(("localhost:80", "127.0.0.1:80"))
        host = self.headers.get_all("Host", [])
        origin = self.headers.get_all("Origin", [])
        sec_fetch_site = self.headers.get("Sec-Fetch-Site")
        if len(host) != 1 or host[0] not in hosts:
            return False
        if sec_fetch_site in ("cross-site", "same-site"):
            return False
        if write:
            # Mutations require an exact same-origin header (when sent by browsers) and matching CSRF token.
            if origin and origin != [f"http://{host[0]}"]:
                return False
            if sec_fetch_site and sec_fetch_site != "same-origin":
                return False
            presented = self.headers.get("X-OAL-Token", "")
            return bool(presented) and secrets.compare_digest(presented, self._token())
        return not origin or origin == [f"http://{host[0]}"]

    def read_json_body(self) -> dict:
        ctype = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
        if ctype != "application/json":
            raise BadRequest("Expected Content-Type: application/json.")
        raw_len = self.headers.get("Content-Length")
        if raw_len is None or not re.fullmatch(r"[0-9]{1,8}", raw_len):
            raise BadRequest("Missing or invalid Content-Length.")
        length = int(raw_len)
        if length > MAX_BODY_BYTES:
            raise BadRequest(f"Request body exceeds {MAX_BODY_BYTES} bytes.")
        raw = self.rfile.read(length)
        if len(raw) != length:
            raise BadRequest("Incomplete request body.")
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise BadRequest("Request body must be valid UTF-8 JSON.") from exc
        if not isinstance(parsed, dict):
            raise BadRequest("Request body must be a JSON object.")
        return parsed

    def fail(self, status: int, code: str, message: str) -> None:
        request_id = uuid4().hex
        if self.path.startswith("/api/"):
            self.json({"error": {"code": code, "message": message, "request_id": request_id}}, status)
        else:
            title = HTTPStatus(status).phrase
            body = (
                f"<!doctype html><html lang='en'><head><meta charset='utf-8'>"
                f"<title>{title} · Open Agentic Lab</title></head><body>"
                f"<h1>{title}</h1><p>{message}</p><small>Request {request_id}</small></body></html>"
            )
            self.respond(status, "text/html; charset=utf-8", body.encode())

    def _handle(self, fn, *, write: bool = False) -> None:
        if not self.trusted_request(write=write):
            return self.fail(403, "forbidden", "Use the local loopback address with a valid session token.")
        try:
            fn()
        except BadRequest as exc:
            self.fail(400, "invalid_request", str(exc))
        except Conflict as exc:
            self.fail(409, "conflict", str(exc))
        except Missing as exc:
            self.fail(404, "not_found", str(exc) or "This record could not be found.")
        except (LabError, PilotError, VariableStarsPilotError) as exc:
            self.fail(422, "validation_error", str(exc))
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (sqlite3.Error, OSError):
            self.fail(503, "unavailable", "The local records are unavailable. Reload after checking the lab.")
        except (KeyError, TypeError, ValueError):
            self.fail(500, "invalid_state", "The local record or catalogue could not be read.")

    def do_GET(self):
        self._handle(self.route_get, write=False)

    do_HEAD = do_GET

    def do_POST(self):
        self._handle(self.route_post, write=True)

    def unsupported(self):
        self.fail(405, "method_not_allowed", "Unsupported HTTP method.")

    do_PUT = do_DELETE = do_PATCH = do_OPTIONS = unsupported

    def _serve_static(self, rel_path: str) -> bool:
        if not STATIC_ROOT.is_dir():
            return False
        clean = rel_path.lstrip("/")
        if not clean or ".." in Path(clean).parts or "\\" in clean:
            return False
        target = (STATIC_ROOT / clean).resolve()
        if not target.is_relative_to(STATIC_ROOT.resolve()) or not target.is_file():
            return False
        mime = MIME_TYPES.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        immutable = clean.startswith("assets/")
        self.respond(200, mime, target.read_bytes(), immutable_asset=immutable)
        return True

    def _serve_spa_index(self) -> None:
        index = STATIC_ROOT / "index.html"
        if not index.is_file():
            return self.fail(
                503,
                "dashboard_not_built",
                "Dashboard bundle is missing. Build apps/dashboard/web with `npm run build`.",
            )
        self.respond(200, "text/html; charset=utf-8", index.read_bytes())

    def route_get(self) -> None:
        if len(self.path) > 2048 or not self.path.startswith("/") or self.path.startswith("//"):
            raise BadRequest("Invalid request target.")
        parsed = urlsplit(self.path)
        path = parsed.path

        if path == "/api/v1/health":
            parameters(parsed.query, ())
            return self.json({"status": "ok", "mode": "local", "api_version": 1})

        if path == "/api/v1/lab":
            args = parameters(parsed.query, ("check_llama",))
            check_llama = args.get("check_llama") == "1"
            summary = lab_summary(self.store, check_llama=check_llama)
            summary["csrf_token"] = self._token()
            return self.json(summary)

        if path == "/api/v1/workspace":
            parameters(parsed.query, ())
            return self.json(workspace_snapshot(self.store))

        if path == "/api/v1/reviews":
            parameters(parsed.query, ())
            return self.json(review_queue(self.store))

        if path == "/api/v1/activity":
            args = parameters(parsed.query, ("limit",))
            limit = integer(args.get("limit", "100"), 1, 200)
            return self.json({"items": activity_feed(self.store, limit=limit)})

        if path == "/api/v1/discovery":
            args = parameters(parsed.query, ("domain", "q", "limit", "cursor", "enriched"))
            domain = args.get("domain", "")
            if domain and domain not in self.store.allowed_domains():
                raise BadRequest("Unsupported domain filter.")
            query = args.get("q", "")
            if args.get("enriched") == "1":
                items = enriched_candidates(self.store, query=query, domain=domain or None)
            elif domain and domain not in DOMAINS:
                items = []  # The bundled public catalogue has no briefs for a custom domain.
            else:
                items = candidates(query=query, domain=domain or None)
            return self.json(list_page(items, args))

        if path == "/api/v1/domains":
            parameters(parsed.query, ())
            return self.json(domains.registry(self.store))

        if path == "/api/v1/settings/provider":
            parameters(parsed.query, ())
            return self.json(settings.effective(self.store))

        if path == "/api/v1/papers":
            args = parameters(parsed.query, ("domain", "limit"))
            domain = args.get("domain") or None
            if domain is not None and domain not in self.store.allowed_domains():
                raise BadRequest("Unsupported domain filter.")
            limit = integer(args.get("limit", "20"), 1, 100)
            return self.json({"items": ArxivLookup(self.store).snapshots(domain, limit=limit)})

        paper_match = re.fullmatch(r"/api/v1/papers/(arxiv-[0-9a-f]{16})", path)
        if paper_match:
            parameters(parsed.query, ())
            return self.json(ArxivLookup(self.store).snapshot(paper_match.group(1)))

        if path == "/api/v1/discovery/synthesized":
            args = parameters(parsed.query, ("domain",))
            domain = args.get("domain") or None
            if domain is not None and domain not in self.store.allowed_domains():
                raise BadRequest("Unsupported domain filter.")
            runs = self.store.synthesis_runs(limit=20, domain=domain)
            return self.json({"items": synthesis.candidates(self.store, domain), "runs": runs})

        synth_match = re.fullmatch(r"/api/v1/discovery/synthesized/(synth-[0-9a-f]{12})", path)
        if synth_match:
            parameters(parsed.query, ())
            return self.json(synthesis.candidate(self.store, synth_match.group(1)))

        meta_match = re.fullmatch(r"/api/v1/metadata/([a-z][a-z0-9_]{1,47})", path)
        if meta_match:
            parameters(parsed.query, ())
            domain = meta_match.group(1)
            if domain not in self.store.allowed_domains():
                raise BadRequest("Unsupported domain.")
            return self.json(MetadataLookup(self.store).cached(domain))

        if path == "/api/v1/projects":
            args = parameters(parsed.query, ("limit", "cursor"))
            items = sorted(self.store.projects(), key=lambda item: item["id"])
            return self.json(list_page(items, args))

        wb_match = re.fullmatch(r"/api/v1/projects/([a-zA-Z0-9_-]+)/workbench", path)
        if wb_match:
            parameters(parsed.query, ())
            return self.json(project_workbench(self.store, wb_match.group(1)))

        proj_match = re.fullmatch(
            r"/api/v1/projects/([a-zA-Z0-9_-]+)(?:/(records)(?:/([a-zA-Z0-9_-]+))?)?",
            path,
        )
        if proj_match:
            project_id, records_path, record_id = proj_match.groups()
            if records_path and not record_id:
                args = parameters(parsed.query, ("limit", "cursor"))
                return self.json(list_page(self.store.records(project_id), args))
            parameters(parsed.query, ())
            if not records_path:
                return self.json(self.store.project(project_id))
            _, records = self.store.read_project(project_id)
            record = next((r for r in records if r["id"] == record_id), None)
            if record is None:
                raise Missing("Unknown record")
            return self.json(record)

        if path.startswith("/api/"):
            return self.fail(404, "not_found", "Unknown API endpoint.")

        # Serve static assets or SPA fallback for known frontend routes.
        if path != "/" and self._serve_static(path):
            return
        if (
            path in ("/", "/discover", "/projects", "/inputs", "/runs", "/reviews", "/activity", "/settings")
            or re.fullmatch(r"/projects/[a-zA-Z0-9_-]+(?:/(?:evidence|records|manuscript|records/[a-zA-Z0-9_-]+))?", path)
        ):
            return self._serve_spa_index()
        self.fail(404, "not_found", "This page could not be found.")

    def route_post(self) -> None:
        if len(self.path) > 2048 or not self.path.startswith("/api/v1/"):
            return self.fail(404, "not_found", "Unknown API endpoint.")
        path = urlsplit(self.path).path
        body = self.read_json_body()

        def req_str(key: str, default: str | None = None) -> str:
            val = body.get(key, default)
            if not isinstance(val, str) or not val.strip():
                raise BadRequest(f"Field '{key}' must be a non-empty string.")
            return val.strip()

        def req_int(key: str) -> int:
            val = body.get(key)
            if type(val) is not int:
                raise BadRequest(f"Field '{key}' must be an integer.")
            return val

        def req_id() -> str:
            val = body.get("request_id")
            if val is None:
                return f"ui-{uuid4().hex}"
            if not isinstance(val, str) or not val.strip():
                raise BadRequest("Field 'request_id' must be a non-empty string.")
            return val.strip()

        def opt_str(key: str) -> str | None:
            val = body.get(key)
            if val is None or (isinstance(val, str) and not val.strip()):
                return None
            if not isinstance(val, str):
                raise BadRequest(f"Field '{key}' must be a string or null.")
            return val.strip()

        def opt_list(key: str) -> list | None:
            val = body.get(key)
            if val is not None and (not isinstance(val, list) or not all(isinstance(v, str) for v in val)):
                raise BadRequest(f"Field '{key}' must be a list of strings or null.")
            return val

        if path == "/api/v1/domains":
            allowed_keys = set(domains.DOMAIN_FIELDS) | {"actor", "rationale", "safety_attestation",
                                                         "revision", "request_id"}
            unknown = sorted(set(body) - allowed_keys)
            if unknown:
                raise BadRequest("Unknown domain fields: " + ", ".join(unknown))
            fields = {key: body[key] for key in domains.DOMAIN_FIELDS if key in body}
            revision = body.get("revision", 0)
            if type(revision) is not int:
                raise BadRequest("Field 'revision' must be an integer.")
            registered = domains.register(
                self.store, fields, actor=req_str("actor"), rationale=opt_str("rationale") or "",
                safety_attestation=body.get("safety_attestation"), request_id=req_id(), expected_revision=revision,
            )
            return self.json({**registered, "kind": "custom"}, status=201)

        if path == "/api/v1/settings/provider":
            allowed_keys = set(settings.FIELDS) | {"actor", "request_id", "expected_revision"}
            unknown = sorted(set(body) - allowed_keys)
            if unknown:
                secret_markers = ("key", "token", "secret", "pass", "auth")
                if any(any(marker in key.lower() for marker in secret_markers) for key in unknown):
                    raise BadRequest(
                        "Never send an API key or secret. Set api_key_env to the name of an environment variable."
                    )
                raise BadRequest("Unknown settings fields: " + ", ".join(unknown))
            updates = {key: body[key] for key in settings.FIELDS if key in body}
            expected = body.get("expected_revision")
            if expected is not None and type(expected) is not int:
                raise BadRequest("Field 'expected_revision' must be an integer or null.")
            return self.json(settings.save(self.store, updates, actor=req_str("actor"), request_id=req_id(),
                                           expected_revision=expected))

        if path == "/api/v1/papers/search":
            max_results = body.get("max_results", 10)
            if type(max_results) is not int:
                raise BadRequest("Field 'max_results' must be an integer.")
            snapshot = ArxivLookup(self.store).search(
                req_str("domain"), opt_str("query"), max_results=max_results, categories=opt_list("categories"),
                sort=opt_str("sort") or "relevance",
            )
            return self.json(snapshot)

        if path == "/api/v1/discovery/synthesize":
            run = synthesis.synthesize(
                self.store, domain=req_str("domain"), snapshot_id=req_str("snapshot_id"), actor=req_str("actor"),
                request_id=req_id(), arxiv_ids=opt_list("arxiv_ids"), focus=opt_str("focus"),
                provider=opt_str("provider"), model=opt_str("model"),
            )
            return self.json(run)

        synth_match = re.fullmatch(r"/api/v1/discovery/synthesized/(synth-[0-9a-f]{12})/(triage|accept)", path)
        if synth_match:
            candidate_id, action = synth_match.groups()
            if action == "triage":
                result = synthesis.triage(
                    self.store, candidate_id, req_str("actor"), req_str("reason"), req_id(),
                    decision=req_str("decision"), expected_sha256=req_str("sha256"),
                    expected_triage_revision=req_int("triage_revision"),
                )
                return self.json(result)
            checks = body.get("checks")
            if not isinstance(checks, dict):
                raise BadRequest("Field 'checks' must be a JSON object.")
            project = synthesis.accept(
                self.store, candidate_id, req_str("actor"), req_str("reason"), req_id(),
                expected_sha256=req_str("sha256"), checks=checks,
                expected_triage_revision=req_int("triage_revision"),
            )
            return self.json(project, status=201)

        if path == "/api/v1/evaluation/run":
            return self.json(run_suite())

        if path == "/api/v1/interchange/import-brief":
            unknown = sorted(set(body) - {"brief"})
            if unknown or "brief" not in body or not isinstance(body["brief"], dict):
                raise BadRequest("Field 'brief' must be a JSON object and no extra fields are allowed.")
            return self.json(interchange.import_public_brief(body["brief"]))

        if path == "/api/v1/projects":
            project = self.store.create_project(
                title=req_str("title"),
                domain=req_str("domain"),
                question=req_str("question"),
                actor=req_str("actor"),
                request_id=req_id(),
            )
            return self.json(project, status=201)

        disc_match = re.fullmatch(r"/api/v1/discovery/([a-z0-9-]+)/(triage|accept)", path)
        if disc_match:
            candidate_id, action = disc_match.groups()
            if action == "triage":
                result = triage(
                    self.store,
                    candidate_id,
                    req_str("actor"),
                    req_str("reason"),
                    req_id(),
                    decision=req_str("decision"),
                    expected_sha256=req_str("sha256"),
                    expected_triage_revision=req_int("triage_revision"),
                )
                return self.json(result, status=200)
            checks = body.get("checks")
            if not isinstance(checks, dict):
                raise BadRequest("Field 'checks' must be a JSON object.")
            project = accept(
                self.store,
                candidate_id,
                req_str("actor"),
                req_str("reason"),
                req_id(),
                expected_sha256=req_str("sha256"),
                checks=checks,
                expected_triage_revision=req_int("triage_revision"),
            )
            return self.json(project, status=201)

        meta_match = re.fullmatch(r"/api/v1/metadata/([a-z][a-z0-9_]{1,47})/refresh", path)
        if meta_match:
            domain = meta_match.group(1)
            if domain not in self.store.allowed_domains():
                raise BadRequest("Unsupported domain.")
            return self.json(MetadataLookup(self.store).refresh(domain))

        act_match = re.fullmatch(
            r"/api/v1/projects/([a-zA-Z0-9_-]+)/(submit|decide|revise|analyze|suggest|approve-export|export|public-manifest|reproductions)",
            path,
        )
        if act_match:
            project_id, action = act_match.groups()
            revision = req_int("revision")

            if action == "export":
                bundle = workflow.export_bundle(self.store, project_id, revision)
                saved = save_bundle(self.store.directory, bundle)
                return self.json(saved, status=200)

            if action == "public-manifest":
                allowed_keys = {
                    "revision", "manifest_id", "title", "rights_statement", "candidate_id", "domain",
                    "question", "external_review", "publication", "status", "supersedes_manifest_id", "status_note",
                }
                unknown = sorted(set(body) - allowed_keys)
                if unknown:
                    raise BadRequest("Unknown public manifest fields: " + ", ".join(unknown))
                bundle = workflow.export_bundle(self.store, project_id, revision)
                manifest = interchange.build_public_result_manifest(
                    bundle,
                    manifest_id=req_str("manifest_id"),
                    title=req_str("title"),
                    rights_statement=req_str("rights_statement"),
                    candidate_id=opt_str("candidate_id"),
                    domain=opt_str("domain"),
                    question=opt_str("question"),
                    external_review=body.get("external_review", "not_obtained"),
                    publication=body.get("publication", "not_published"),
                    status=body.get("status", "active"),
                    supersedes_manifest_id=opt_str("supersedes_manifest_id"),
                    status_note=opt_str("status_note"),
                )
                return self.json({
                    "manifest": manifest,
                    "canonical_json": interchange.canonical_manifest_json(manifest),
                    "sha256": interchange.canonical_digest(manifest),
                    "scope": "local_preview_only",
                })

            actor = req_str("actor")
            request_id = req_id()

            if action == "submit":
                content = body.get("content")
                if not isinstance(content, dict):
                    raise BadRequest("Field 'content' must be a JSON object.")
                project = workflow.submit(self.store, project_id, revision, request_id, actor, content)
                return self.json(project)

            if action == "decide":
                project = workflow.decide(
                    self.store,
                    project_id,
                    revision,
                    request_id,
                    actor,
                    req_str("decision"),
                    req_str("reason"),
                    body.get("outcome", "not_evaluated"),
                )
                return self.json(project)

            if action == "revise":
                question = body.get("question")
                if question is not None and (not isinstance(question, str) or not question.strip()):
                    question = None
                project = workflow.revise(
                    self.store,
                    project_id,
                    revision,
                    request_id,
                    actor,
                    req_str("stage"),
                    req_str("reason"),
                    question=question,
                )
                return self.json(project)

            if action == "analyze":
                method = req_str("method")
                if method == "fixture":
                    project = workflow.fixture(self.store, project_id, revision, request_id, actor)
                elif method == "camels-run":
                    project = workflow.camels_development(self.store, project_id, revision, request_id, actor)
                elif method == "variable-stars-run":
                    project = workflow.variable_stars_development(self.store, project_id, revision, request_id, actor)
                elif method in ("camels-eval-reserved", "variable-stars-eval-reserved"):
                    if body.get("confirm_reserved_once") is not True:
                        raise BadRequest("Field 'confirm_reserved_once' must be true for the single reserved evaluation.")
                    reserved_sha256 = body.get("reserved_sha256")
                    if reserved_sha256 is not None and not isinstance(reserved_sha256, str):
                        raise BadRequest("Field 'reserved_sha256' must be a string or null.")
                    evaluator = (workflow.camels_evaluate_reserved if method == "camels-eval-reserved"
                                 else workflow.variable_stars_evaluate_reserved)
                    project = evaluator(
                        self.store, project_id, revision, request_id, actor,
                        confirm_reserved_once=True, reserved_sha256=reserved_sha256,
                    )
                    # The project status is unchanged by a failed attempt; report the attempt itself.
                    summary = workflow.reserved_evaluation_summary(self.store, project_id, project["revision"])
                    project = {**project, "evaluation": summary}
                else:
                    raise BadRequest(
                        "Supported methods are 'fixture', 'camels-run', 'camels-eval-reserved', "
                        "'variable-stars-run' and 'variable-stars-eval-reserved'."
                    )
                return self.json(project)

            if action == "reproductions":
                report = body.get("report")
                if not isinstance(report, dict):
                    raise BadRequest("Field 'report' must be a JSON object.")
                project = workflow.record_reproduction(self.store, project_id, revision, request_id, actor, report)
                return self.json(project, status=201)

            if action == "suggest":
                role = req_str("role")
                local_model = body.get("local_model")
                if local_model is not None and not isinstance(local_model, str):
                    raise BadRequest("Field 'local_model' must be a string or null.")
                if isinstance(local_model, str) and not local_model.strip():
                    local_model = None
                retry_of = body.get("retry_of")
                if retry_of is not None and not isinstance(retry_of, str):
                    raise BadRequest("Field 'retry_of' must be a string or null.")
                project = suggest(
                    self.store,
                    project_id,
                    revision,
                    request_id,
                    actor,
                    role,
                    retry_of=retry_of,
                    local_model=local_model,
                    provider=opt_str("provider"),
                )
                return self.json(project)

            if action == "approve-export":
                rights_checked = body.get("rights_checked")
                if rights_checked is not True:
                    raise LabError("confirm rights and privacy of the exact local draft contents")
                project = workflow.approve_export(
                    self.store,
                    project_id,
                    revision,
                    request_id,
                    actor,
                    req_str("reason"),
                    rights_checked=True,
                )
                return self.json(project)

        self.fail(404, "not_found", "Unknown API endpoint.")


def serve(store: Store, port: int) -> None:
    token = secrets.token_hex(32)
    with ThreadingHTTPServer(("127.0.0.1", port), partial(LabHandler, store=store, csrf_token=token)) as server:
        server.csrf_token = token
        print(f"Open Agentic Lab: http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()
