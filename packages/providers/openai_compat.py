"""Bounded chat completions on an operator-chosen OpenAI-compatible server.

Supported endpoints are a loopback server on an explicit port (llama-server, Ollama, vLLM,
LM Studio and similar) or, only with an explicit ``allow_remote`` opt-in, an HTTPS endpoint. An
API key is read at call time from the environment variable the operator names; the key itself is
never accepted as a setting, stored, logged or echoed in an error.

The client sends exactly one POST per call, follows no redirects, ignores ambient proxy settings,
requests no tools and refuses tool calls, incomplete generations and malformed JSON.
"""
from __future__ import annotations

import http.client
import json
import os
import re
import socket
import ssl
from collections.abc import Callable
from dataclasses import dataclass, field
from threading import Timer
from urllib.parse import urlsplit

from packages.research_core.store import LabError

from .adapters import Completion, LocalInferenceError

MODEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}")
ENV_NAME = re.compile(r"[A-Z_][A-Z0-9_]{0,63}")
_HOSTNAME = re.compile(r"(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
_PATH = re.compile(r"(?:/[A-Za-z0-9._~-]+)*/?")
# Resolve loopback names numerically so local name resolution cannot redirect a prompt.
_LOOPBACK = {"127.0.0.1": "127.0.0.1", "localhost": "127.0.0.1", "::1": "::1"}
SUGGESTION_BYTES = 24 * 1024
SYNTHESIS_BYTES = 256 * 1024
PROBE_BYTES = 64 * 1024


@dataclass(frozen=True)
class Endpoint:
    scheme: str
    host: str
    connect_host: str
    port: int
    base_path: str
    remote: bool

    @property
    def url(self) -> str:
        host = f"[{self.host}]" if ":" in self.host else self.host
        return f"{self.scheme}://{host}:{self.port}{self.base_path}"

    def path(self, suffix: str) -> str:
        """Join an API path such as ``/chat/completions`` onto the base, adding ``/v1`` once."""
        base = self.base_path if self.base_path.endswith("/v1") else self.base_path + "/v1"
        return base + suffix


def parse_endpoint(url: object, *, allow_remote: bool = False) -> Endpoint:
    """Validate a provider URL: loopback HTTP on an explicit port, or opt-in HTTPS."""
    if not isinstance(url, str) or not 1 <= len(url) <= 300:
        raise LabError("endpoint_url must be a URL of at most 300 characters")
    if any(c.isspace() or ord(c) < 32 for c in url) or "\\" in url:
        raise LabError("endpoint_url must not contain spaces, control characters or backslashes")
    try:
        parts = urlsplit(url)
        port = parts.port
        hostname = (parts.hostname or "").lower()
    except ValueError as exc:
        raise LabError("endpoint_url is not a valid URL") from exc
    if parts.username is not None or parts.password is not None or "@" in parts.netloc:
        raise LabError("endpoint_url must not contain credentials; name an API key environment variable instead")
    if parts.query or parts.fragment or url.endswith(("?", "#")):
        raise LabError("endpoint_url must not contain a query or fragment")
    if not _PATH.fullmatch(parts.path or ""):
        raise LabError("endpoint_url path may contain only letters, digits and . _ ~ - segments")
    if any(segment in (".", "..") for segment in (parts.path or "").split("/")):
        raise LabError("endpoint_url path must not contain '.' or '..' segments")
    base_path = (parts.path or "").rstrip("/")
    loopback = hostname in _LOOPBACK
    if parts.scheme == "http":
        if not loopback:
            raise LabError("plain HTTP is allowed only for a loopback server (127.0.0.1, localhost or ::1)")
        if port is None:
            raise LabError("give the loopback server's explicit port, e.g. http://127.0.0.1:8080")
    elif parts.scheme == "https":
        if not loopback:
            if allow_remote is not True:
                raise LabError("a non-loopback endpoint requires the explicit allow_remote opt-in")
            if not _HOSTNAME.fullmatch(hostname):
                raise LabError("remote endpoint must use a DNS host name")
        port = 443 if port is None else port
    else:
        raise LabError("endpoint_url must use http (loopback only) or https")
    if not 1 <= port <= 65535:
        raise LabError("endpoint port must be from 1 to 65535")
    return Endpoint(parts.scheme, hostname, _LOOPBACK.get(hostname, hostname), port, base_path, not loopback)


def _disconnect(sock: socket.socket | None) -> None:
    if sock is None:
        return
    try:
        sock.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass


def http_exchange(endpoint: Endpoint, method: str, path: str, body: bytes | None, headers: dict[str, str],
                  timeout: float, max_bytes: int) -> bytes:
    """One request with a total deadline once connected and a bounded JSON reply."""
    if endpoint.scheme == "https":
        connection: http.client.HTTPConnection = http.client.HTTPSConnection(
            endpoint.connect_host, endpoint.port, timeout=timeout, context=ssl.create_default_context())
    else:
        connection = http.client.HTTPConnection(endpoint.connect_host, endpoint.port, timeout=timeout)
    timer = None
    try:
        connection.connect()
        timer = Timer(timeout, _disconnect, args=(connection.sock,))
        timer.daemon = True
        timer.start()
        connection.request(method, path, body, headers)
        with connection.getresponse() as response:
            if response.status in (401, 403):
                raise LocalInferenceError("provider_auth_error")
            if response.status != 200:
                raise LocalInferenceError("provider_http_error")
            if response.headers.get_content_type() != "application/json":
                raise LocalInferenceError("invalid_response")
            raw = response.read(max_bytes + 1)
        if len(raw) > max_bytes:
            raise LocalInferenceError("response_too_large")
        return raw
    except (OSError, http.client.HTTPException) as exc:
        raise LocalInferenceError("provider_transport_error") from exc
    finally:
        if timer is not None:
            timer.cancel()
        connection.close()


Exchange = Callable[[Endpoint, str, str, "bytes | None", dict, float, int], bytes]


def _unique_object(pairs: list[tuple[str, object]]) -> dict:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate response field")
        result[key] = value
    return result


def _count(usage: dict, key: str) -> int | None:
    value = usage.get(key)
    if value is not None and (type(value) is not int or not 0 <= value < 2**63):
        raise ValueError("invalid usage count")
    return value


def parse_chat_response(raw: bytes, requested_model: str) -> Completion:
    """Validate one assistant text choice and parse its content as a JSON object."""
    try:
        reply = json.loads(raw, object_pairs_hook=_unique_object)
        if not isinstance(reply, dict) or not isinstance(reply.get("choices"), list) or len(reply["choices"]) != 1:
            raise ValueError("unexpected choice count")
        choice = reply["choices"][0]
        message = choice["message"]
        if (choice.get("finish_reason") != "stop" or message.get("role") != "assistant"
                or message.get("tool_calls") or message.get("function_call")):
            raise ValueError("incomplete or non-text response")
        content = message.get("content")
        if not isinstance(content, str):
            raise ValueError("missing content")
        result = json.loads(content, object_pairs_hook=_unique_object)
        if not isinstance(result, dict):
            raise ValueError("content must be a JSON object")
        usage = reply.get("usage") or {}
        if not isinstance(usage, dict):
            raise ValueError("invalid usage")
        model = reply.get("model")
        response_model = model if isinstance(model, str) and MODEL.fullmatch(model) else None
        fingerprint = reply.get("system_fingerprint")
        if not isinstance(fingerprint, str) or not re.fullmatch(r"[\w.-]{1,120}", fingerprint):
            fingerprint = None
        return Completion(result, _count(usage, "prompt_tokens"), _count(usage, "completion_tokens"),
                          fingerprint, response_model or None)
    except (ValueError, KeyError, IndexError, TypeError, AttributeError, UnicodeError, RecursionError) as exc:
        raise LocalInferenceError("invalid_response") from exc


@dataclass(frozen=True)
class ChatClient:
    """A configured endpoint. The transport is injectable so tests never open a socket."""

    endpoint: Endpoint
    api_key_env: str | None = None
    timeout: float = 60
    exchange: Exchange = field(default=http_exchange, repr=False, compare=False)

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if self.api_key_env:
            key = os.environ.get(self.api_key_env)
            if not key:
                raise LocalInferenceError("api_key_missing")
            if any(ord(c) < 33 or ord(c) > 126 for c in key) or len(key) > 4096:
                raise LocalInferenceError("api_key_invalid")
            headers["Authorization"] = f"Bearer {key}"
        return headers

    def complete(self, body: dict, *, max_bytes: int = SUGGESTION_BYTES) -> Completion:
        encoded = json.dumps(body, ensure_ascii=False, allow_nan=False, separators=(",", ":"),
                             sort_keys=True).encode()
        raw = self.exchange(self.endpoint, "POST", self.endpoint.path("/chat/completions"), encoded,
                            self._headers(), self.timeout, max_bytes)
        return parse_chat_response(raw, body.get("model", ""))


@dataclass(frozen=True)
class OpenAICompatProvider:
    """Role-suggestion adapter: sends the prebuilt public payload to the configured endpoint."""

    body: dict
    client: ChatClient
    name = "openai_compat"
    version = "chat-completions/v1"

    def suggest(self, request) -> Completion:
        # The private artifact reference in RoleRequest stays outside the wire payload.
        return self.client.complete(self.body, max_bytes=SUGGESTION_BYTES)


def probe(endpoint: Endpoint, *, timeout: float = 0.8, exchange: Exchange = http_exchange) -> dict:
    """Credential-free reachability check of a loopback server; remote endpoints are never probed."""
    status: dict = {"checked": True, "reachable": False, "endpoint": endpoint.url, "remote": endpoint.remote,
                    "models": []}
    if endpoint.remote:
        return {**status, "checked": False, "reachable": None,
                "reason": "remote endpoints are not probed from the dashboard"}
    try:
        raw = exchange(endpoint, "GET", endpoint.path("/models"), None, {"Accept": "application/json"},
                       timeout, PROBE_BYTES)
    except LocalInferenceError as exc:
        return {**status, "error_code": str(exc)}
    status["reachable"] = True
    try:
        listing = json.loads(raw)
        rows = listing.get("data") if isinstance(listing, dict) else None
        if isinstance(rows, list):
            ids = [row.get("id") for row in rows[:50] if isinstance(row, dict)]
            status["models"] = [value for value in ids if isinstance(value, str) and MODEL.fullmatch(value)]
    except (ValueError, RecursionError):
        status["error_code"] = "invalid_model_listing"
    return status
