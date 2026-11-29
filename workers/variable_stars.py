"""Launch and verify the isolated variable-star phase-template worker.

The worker reads one light-curve CSV from stdin, installs the shared Linux seccomp allowlist and
resource limits, and writes one JSON report to a pipe. This module checks every field of that report
before a caller may record it.
"""

import hashlib
import json
import math
from pathlib import Path
import statistics
import subprocess
import sys

from ._variable_stars_worker import (
    COLUMNS as COLUMNS, HEADER as HEADER, MAX_BYTES as MAX_BYTES, MAX_OBJECTS, MAX_OUTPUT, METHOD_ID,
    METHOD_VERSION, PHASE_BINS, SURVEY_A, SURVEY_B, frozen_rule as frozen_rule,
)

WALL_SECONDS = 10
SOURCES = ("variable_stars.py", "_variable_stars_worker.py", "_fixture_worker.py")
REASONS = {"confirmed", "template_not_better_than_null", "correlation_below_threshold", "correlation_undefined"}
UNSCORED = {"no_good_observations", "no_good_survey_a_observations", "no_good_survey_b_observations"}


class PilotError(RuntimeError):
    """The variable-star worker could not return a verified report."""


def method_identity() -> dict:
    """Bind the computation, the launcher and the Linux isolation implementation by SHA-256."""
    root = Path(__file__).resolve().parent
    sources = {f"workers/{name}": hashlib.sha256((root / name).read_bytes()).hexdigest() for name in SOURCES}
    canonical = json.dumps(sources, sort_keys=True, separators=(",", ":")).encode("ascii")
    return {"id": METHOD_ID, "version": METHOD_VERSION,
            "sha256": hashlib.sha256(canonical).hexdigest(), "files": sources}


def _count(value: object) -> bool:
    return type(value) is int and value >= 0


def _real(value: object, low: float = -math.inf, high: float = math.inf) -> bool:
    if type(value) is int:
        value = float(value)
    return type(value) is float and math.isfinite(value) and low <= value <= high


def _check(condition: bool, message: str) -> None:
    if not condition:
        raise PilotError(f"Unexpected variable-star worker report: {message}.")


def _validate_inventory(report: dict) -> None:
    fields = {"rows", "object_count", "object_ids", "surveys", "excluded_by_flag", "excluded_observations"}
    _check(isinstance(report, dict) and report.keys() == fields, "inventory fields")
    ids = report["object_ids"]
    _check(isinstance(ids, list) and all(isinstance(i, str) for i in ids) and ids == sorted(set(ids))
           and len(ids) == report["object_count"] and 1 <= len(ids) <= MAX_OBJECTS, "object identifiers")
    surveys = report["surveys"]
    _check(isinstance(surveys, dict) and surveys.keys() == {SURVEY_A, SURVEY_B}, "survey labels")
    for counts in surveys.values():
        _check(isinstance(counts, dict) and counts.keys() == {"rows", "good", "excluded", "objects_with_good"}
               and all(_count(v) for v in counts.values()), "survey counts")
        _check(counts["good"] + counts["excluded"] == counts["rows"] and counts["good"] > 0
               and 0 < counts["objects_with_good"] <= report["object_count"], "survey count totals")
    flags = report["excluded_by_flag"]
    _check(isinstance(flags, dict) and "good" not in flags and all(_count(v) and v for v in flags.values()),
           "quality-flag exclusions")
    excluded = sum(flags.values())
    _check(report["excluded_observations"] == excluded == sum(c["excluded"] for c in surveys.values())
           and report["rows"] == sum(c["rows"] for c in surveys.values()), "exclusion accounting")


def _validate_object(item: dict, rule: dict) -> None:
    common = {"object_id", "period_days", "survey_a_good", "survey_b_good", "status", "reason"}
    _check(isinstance(item, dict) and isinstance(item.get("object_id"), str), "per-object entry")
    _check(_real(item.get("period_days"), 0) and item["period_days"] > 0
           and _count(item.get("survey_a_good")) and _count(item.get("survey_b_good")), "per-object counts")
    if item.get("status") == "unscored":
        _check(item.keys() == common and item["reason"] in UNSCORED, "unscored entry")
        expected_unscored = ("no_good_observations" if item["survey_a_good"] == 0 and item["survey_b_good"] == 0
                             else "no_good_survey_a_observations" if item["survey_a_good"] == 0
                             else "no_good_survey_b_observations")
        _check(item["reason"] == expected_unscored
               and (item["survey_a_good"] == 0 or item["survey_b_good"] == 0), "unscored reason")
        return
    fields = common | {"confirmed", "survey_a_median_mag", "survey_b_median_mag", "template_bins",
                       "pooled_fallback", "fallback_bins", "fallback_observations", "shared_bins",
                       "phase_correlation", "template_mae", "null_baseline_mae", "mae_improvement_mag"}
    _check(item.keys() == fields and item["status"] == "scored" and item["reason"] in REASONS, "scored entry")
    _check(item["survey_a_good"] > 0 and item["survey_b_good"] > 0, "scored counts")
    bins = item["template_bins"]
    _check(isinstance(bins, list) and len(bins) == PHASE_BINS and any(v is not None for v in bins)
           and all(v is None or _real(v) for v in bins) and _real(item["pooled_fallback"]), "template")
    _check(item["fallback_bins"] == [i for i, v in enumerate(bins) if v is None]
           and _count(item["fallback_observations"]) and item["fallback_observations"] <= item["survey_b_good"],
           "fallback bins")
    _check(_count(item["shared_bins"]) and item["shared_bins"] <= PHASE_BINS - len(item["fallback_bins"]),
           "shared bins")
    _check(all(_real(item[k], 0) for k in ("template_mae", "null_baseline_mae"))
           and _real(item["mae_improvement_mag"]) and _real(item["survey_a_median_mag"])
           and _real(item["survey_b_median_mag"]), "errors")
    _check(math.isclose(item["mae_improvement_mag"], item["null_baseline_mae"] - item["template_mae"],
                        rel_tol=1e-9, abs_tol=1e-12), "improvement")
    correlation = item["phase_correlation"]
    _check(correlation is None or _real(correlation, -1, 1), "correlation")
    _check(item["shared_bins"] >= rule["min_shared_bins"] or correlation is None, "too few shared bins")
    if correlation is None:
        expected = "correlation_undefined"
    elif item["template_mae"] >= item["null_baseline_mae"]:
        expected = "template_not_better_than_null"
    elif correlation < rule["correlation_threshold"]:
        expected = "correlation_below_threshold"
    else:
        expected = "confirmed"
    _check(item["reason"] == expected and item["confirmed"] is (expected == "confirmed"), "decision rule")


def _validate_analysis(report: dict) -> None:
    _check(report["rule"] == frozen_rule(), "decision rule parameters")
    inventory = report["inventory"]
    _validate_inventory(inventory)
    per_object = report["per_object"]
    _check(isinstance(per_object, list)
           and [item.get("object_id") if isinstance(item, dict) else None for item in per_object]
           == inventory["object_ids"], "per-object order")
    for item in per_object:
        _validate_object(item, report["rule"])
    _check(sum(item["survey_a_good"] for item in per_object) == inventory["surveys"][SURVEY_A]["good"]
           and sum(item["survey_b_good"] for item in per_object) == inventory["surveys"][SURVEY_B]["good"]
           and sum(item["survey_a_good"] > 0 for item in per_object) == inventory["surveys"][SURVEY_A]["objects_with_good"]
           and sum(item["survey_b_good"] > 0 for item in per_object) == inventory["surveys"][SURVEY_B]["objects_with_good"],
           "inventory survey totals")
    scored = [item for item in per_object if item["status"] == "scored"]
    _check(bool(scored), "no scored object")
    coverage = report["coverage"]
    observations = sum(item["survey_b_good"] for item in scored)
    _check(isinstance(coverage, dict) and all(_count(v) for v in coverage.values()) and coverage == {
        "objects": len(per_object), "scored_objects": len(scored), "unscored_objects": len(per_object) - len(scored),
        "scored_observations": observations,
        "fallback_bins": sum(len(item["fallback_bins"]) for item in scored),
        "fallback_observations": sum(item["fallback_observations"] for item in scored)}, "coverage")
    metrics = report["metrics"]
    fields = {"template_mae", "null_baseline_mae", "mae_improvement_mag", "median_phase_correlation",
              "confirmed_count", "non_confirmed_count", "unscored_count", "excluded_observations"}
    _check(isinstance(metrics, dict) and metrics.keys() == fields, "metric fields")
    confirmed = sum(item["confirmed"] for item in scored)
    _check(all(_count(metrics[k]) for k in ("confirmed_count", "non_confirmed_count", "unscored_count",
                                            "excluded_observations")), "outcome count types")
    _check(metrics["confirmed_count"] == confirmed and metrics["non_confirmed_count"] == len(scored) - confirmed
           and metrics["unscored_count"] == len(per_object) - len(scored)
           and metrics["excluded_observations"] == inventory["excluded_observations"], "outcome counts")
    for key in ("template_mae", "null_baseline_mae"):
        weighted = math.fsum(item[key] * item["survey_b_good"] for item in scored) / observations
        _check(_real(metrics[key], 0) and math.isclose(metrics[key], weighted, rel_tol=1e-9, abs_tol=1e-12),
               f"aggregate {key}")
    _check(_real(metrics["mae_improvement_mag"]) and math.isclose(
        metrics["mae_improvement_mag"], metrics["null_baseline_mae"] - metrics["template_mae"],
        rel_tol=1e-9, abs_tol=1e-12), "aggregate improvement")
    corrs = [item["phase_correlation"] for item in scored if item["phase_correlation"] is not None]
    median = metrics["median_phase_correlation"]
    if not corrs:
        _check(median is None, "median correlation")
    else:
        _check(_real(median, -1, 1) and math.isclose(median, statistics.median(corrs), rel_tol=1e-9, abs_tol=1e-12),
               "median correlation")


def _validate(report: object, mode: str, digest: str, size: int, development_sha256: str | None) -> dict:
    _check(isinstance(report, dict), "not an object")
    if mode == "inventory":
        identity = {"dataset_sha256", "bytes"}
        _check(report.keys() == identity | {"rows", "object_count", "object_ids", "surveys", "excluded_by_flag",
                                            "excluded_observations"}, "inventory report fields")
        _validate_inventory({k: v for k, v in report.items() if k not in identity})
    else:
        fields = {"dataset_sha256", "bytes", "rule", "per_object", "coverage", "metrics", "inventory"}
        if mode == "reserved_eval":
            fields.add("development_dataset_sha256")
            _check(report.get("development_dataset_sha256") == development_sha256, "development identity")
        _check(report.keys() == fields, "analysis report fields")
        _validate_analysis(report)
    _check(report["dataset_sha256"] == digest and report["bytes"] == size, "dataset identity")
    return report


def _execute(raw: bytes, mode: str, development_sha256: str | None = None, frozen: dict | None = None) -> dict:
    if len(raw) > MAX_BYTES:
        raise PilotError("Light-curve CSV exceeds 4 MiB.")
    if sys.platform != "linux" or sys.implementation.name != "cpython":
        raise PilotError("Variable-star execution requires Linux, CPython and libseccomp.so.2.")
    digest = hashlib.sha256(raw).hexdigest()
    params = [digest]
    if mode == "reserved_eval":
        if frozen != frozen_rule():
            raise PilotError("Reserved evaluation requires the frozen version 1 decision rule.")
        if development_sha256 is None or digest == development_sha256:
            raise PilotError("Expected a separately prepared reserved sample, not the development sample.")
        params += [development_sha256, json.dumps(frozen, allow_nan=False, separators=(",", ":"))]
    # Isolated mode ignores PYTHONPATH and cwd. Add only the framework's installed location.
    launcher = ("import os, sys; sys.path.insert(0, sys.argv[1]); "
                "from workers._variable_stars_worker import main; os._exit(main(*sys.argv[2:]))")
    args = [sys.executable, "-I", "-S", "-B", "-c", launcher, str(Path(__file__).resolve().parents[1]), mode,
            *params]
    try:
        process = subprocess.run(args, input=raw, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                 close_fds=True, cwd="/", env={}, timeout=WALL_SECONDS, check=False)
    except subprocess.TimeoutExpired as exc:
        raise PilotError("Variable-star worker exceeded its wall-time limit.") from exc
    except OSError as exc:
        raise PilotError("Could not execute the variable-star worker.") from exc
    if process.returncode == 77:
        raise PilotError("Could not activate variable-star worker isolation.")
    if process.returncode == 66:
        raise PilotError("The light-curve CSV violates the input contract (exit 66).")
    if process.returncode:
        raise PilotError(f"Variable-star worker produced no report (exit {process.returncode}).")
    if len(process.stdout) > MAX_OUTPUT:
        raise PilotError("Variable-star worker output exceeded its budget.")
    def _unique(pairs: list) -> dict:
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError("duplicate key in worker JSON")
        return obj

    def _no_const(name: str) -> None:
        raise ValueError(f"non-finite constant {name}")

    try:
        report = json.loads(process.stdout.decode("utf-8"), object_pairs_hook=_unique, parse_constant=_no_const)
    except (UnicodeDecodeError, ValueError) as exc:
        raise PilotError("Invalid variable-star worker JSON.") from exc
    return _validate(report, mode, digest, len(raw), development_sha256)


def inspect(raw: bytes) -> dict:
    """Header, byte identity, object and survey counts and quality-flag exclusions. No scores."""
    return _execute(raw, "inventory")


def run_development(raw: bytes) -> dict:
    """Fit phase templates on survey A and score them and the flat null on survey B."""
    return _execute(raw, "development")


def evaluate_reserved(raw: bytes, *, development_sha256: str, frozen: dict) -> dict:
    """Apply the frozen version 1 rule once to a separate held-out sample. Nothing is tuned."""
    return _execute(raw, "reserved_eval", development_sha256, frozen)


def frozen_development_rule(result: dict) -> dict:
    """Extract the decision rule recorded by an accepted development run; it must be the version 1 rule."""
    rule = result.get("rule") if isinstance(result, dict) else None
    if rule != frozen_rule():
        raise PilotError("The development run does not record the frozen version 1 decision rule.")
    return dict(rule)
