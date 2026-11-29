"""Operator provider settings: endpoint, default model, call budgets and timeouts.

Settings are versioned in the private lab (``lab_settings``). Only explicit operator values are
stored; defaults are applied when read. An API key is never a setting: the operator names an
environment variable, and only whether it is currently set is reported.
"""
from __future__ import annotations

import os
from typing import Any

from packages.research_core.store import LabError, Store

from .openai_compat import ENV_NAME, MODEL, parse_endpoint

DEFAULT_ENDPOINT = "http://127.0.0.1:8080"
DEFAULT_PROJECT_CALLS = 12
DEFAULT_ROLE_CALLS = 4
DEFAULT_TIMEOUT = 60
# Hard safety bounds. Generous enough for normal single-investigator work, finite so a runaway
# client or mistaken value cannot issue unbounded calls.
BOUNDS = {"max_project_calls": (1, 100), "max_role_calls": (1, 50), "timeout_seconds": (5, 180)}
FIELDS = ("endpoint_url", "allow_remote", "default_model", "max_project_calls", "max_role_calls",
          "timeout_seconds", "api_key_env")


def _limit_defaults() -> tuple[int, int]:
    # Read at call time so operators (and tests) that adjust the package constants are honoured.
    from packages import providers

    return providers.MAX_PROJECT_CALLS, providers.MAX_ROLE_CALLS


def validate(values: dict[str, Any], current: dict[str, Any] | None = None) -> dict[str, Any]:
    """Merge a partial update onto the current explicit values; ``None`` resets a field to its default."""
    if not isinstance(values, dict):
        raise LabError("expected a settings object")
    unknown = set(values) - set(FIELDS)
    if unknown:
        raise LabError("unknown settings: " + ", ".join(sorted(unknown)))
    merged = {key: value for key, value in (current or {}).items() if key in FIELDS}
    for key, value in values.items():
        if value is None:
            merged.pop(key, None)
        else:
            merged[key] = value
    if "allow_remote" in merged and type(merged["allow_remote"]) is not bool:
        raise LabError("allow_remote must be true or false")
    if "endpoint_url" in merged:
        endpoint = parse_endpoint(merged["endpoint_url"], allow_remote=merged.get("allow_remote", False))
        merged["endpoint_url"] = endpoint.url
    if "default_model" in merged and (not isinstance(merged["default_model"], str)
                                      or not MODEL.fullmatch(merged["default_model"])):
        raise LabError("default_model must be a model name of up to 128 letters, digits and . _ : / @ + -")
    for key, (low, high) in BOUNDS.items():
        if key in merged and (type(merged[key]) is not int or not low <= merged[key] <= high):
            raise LabError(f"{key} must be an integer from {low} to {high}")
    if "api_key_env" in merged:
        name = merged["api_key_env"]
        if not isinstance(name, str) or not ENV_NAME.fullmatch(name):
            raise LabError("api_key_env must be an environment variable NAME such as OAL_PROVIDER_API_KEY, "
                           "never the key itself")
    return merged


def _render_effective(saved: dict[str, Any]) -> dict[str, Any]:
    values = saved["values"]
    project_default, role_default = _limit_defaults()
    allow_remote = values.get("allow_remote", False)
    endpoint = parse_endpoint(values.get("endpoint_url", DEFAULT_ENDPOINT), allow_remote=allow_remote)
    api_key_env = values.get("api_key_env")
    return {
        "revision": saved["revision"], "updated_at": saved["updated_at"], "updated_by": saved["actor"],
        "endpoint_url": endpoint.url, "endpoint_remote": endpoint.remote, "allow_remote": allow_remote,
        "default_model": values.get("default_model"),
        "max_project_calls": values.get("max_project_calls", project_default),
        "max_role_calls": values.get("max_role_calls", role_default),
        "timeout_seconds": values.get("timeout_seconds", DEFAULT_TIMEOUT),
        "api_key_env": api_key_env, "api_key_present": bool(api_key_env and os.environ.get(api_key_env)),
        "explicit": sorted(values), "bounds": {key: list(value) for key, value in BOUNDS.items()},
        "providers": ["mock", "llama.cpp", "openai_compat"],
    }


def effective(store: Store) -> dict[str, Any]:
    """Explicit values with defaults applied. Reports whether the key variable is set, never its value."""
    return _render_effective(store.settings())


def save(store: Store, updates: dict[str, Any], *, actor: str, request_id: str,
         expected_revision: int | None = None) -> dict[str, Any]:
    if not isinstance(updates, dict):
        raise LabError("expected a settings object")
    saved = store.save_settings(
        updates, actor=actor, request_id=request_id, expected_revision=expected_revision,
        merge=lambda current: validate(updates, current),
    )
    return _render_effective(saved)


def limits(store: Store) -> tuple[int, int]:
    """(max project calls, max role calls) currently in force."""
    values = store.settings()["values"]
    project_default, role_default = _limit_defaults()
    return values.get("max_project_calls", project_default), values.get("max_role_calls", role_default)
