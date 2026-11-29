"""Fixed phase-folded template comparison of periodic variable stars across two photometric surveys.

The worker runs under the shared Linux seccomp allowlist and resource limits. Every module it needs is
imported before isolation is installed, because the allowlist does not permit opening files.
"""

import csv
import hashlib
import io
import json
import math
import os
import re
import statistics
import sys


METHOD_ID = "oal.variable_stars.phase_template"
METHOD_VERSION = "1"
COLUMNS = ["object_id", "survey", "hjd", "mag", "mag_err", "period_days", "quality_flag"]
HEADER = ",".join(COLUMNS).encode("ascii")
MAX_BYTES = 4 * 1024 * 1024
MAX_OBJECTS = 200
MAX_OUTPUT = 512 * 1024
SURVEY_A = "primary"
SURVEY_B = "confirmation"
GOOD = "good"
PHASE_BINS = 10
# A fixed reference epoch, never derived from the data. Only phase differences between the surveys matter.
T0_HJD = 2450000.0
CORRELATION_THRESHOLD = 0.5
MIN_SHARED_BINS = 3
HJD_RANGE = (2400000.0, 2600000.0)
MAG_RANGE = (-30.0, 40.0)
MAX_MAG_ERR = 10.0
MAX_PERIOD_DAYS = 100000.0

OBJECT_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._+:-]{0,63}")
QUALITY_FLAG = re.compile(r"[a-z0-9_]{1,32}")
DECIMAL = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]{1,3})?")
SHA256 = re.compile(r"[0-9a-f]{64}")


class InputError(ValueError):
    """The light-curve CSV violates the input contract."""


def frozen_rule() -> dict:
    """Every parameter of the decision rule. Version 1 admits no other values."""
    return {
        "phase_bins": PHASE_BINS, "t0_hjd": T0_HJD, "correlation_threshold": CORRELATION_THRESHOLD,
        "min_shared_bins": MIN_SHARED_BINS, "quality_flag": GOOD, "survey_a": SURVEY_A, "survey_b": SURVEY_B,
    }


def _number(text: str, low: float, high: float, name: str) -> float:
    if not DECIMAL.fullmatch(text):
        raise InputError(f"{name} must be a plain decimal number")
    value = float(text)
    if not math.isfinite(value) or not low <= value <= high:
        raise InputError(f"{name} is outside its accepted range")
    return value


def read_rows(raw: bytes) -> dict:
    """Validate every row, including rows later excluded by their quality flag. Fails closed."""
    if len(raw) > MAX_BYTES:
        raise InputError("light-curve CSV exceeds 4 MiB")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as error:
        raise InputError("light-curve CSV must be UTF-8") from error
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    if next(reader, None) != COLUMNS:
        raise InputError("unexpected light-curve header")
    objects: dict[str, dict] = {}
    seen = set()
    rows = 0
    surveys = {name: {"rows": 0, "good": 0, "excluded": 0} for name in (SURVEY_A, SURVEY_B)}
    excluded_by_flag: dict[str, int] = {}
    for row in reader:
        if len(row) != len(COLUMNS):
            raise InputError("unexpected light-curve column count")
        object_id, survey, hjd, mag, mag_err, period, flag = row
        if not OBJECT_ID.fullmatch(object_id) or object_id != object_id.strip():
            raise InputError("invalid object_id")
        if survey not in surveys:
            raise InputError("survey must be 'primary' or 'confirmation'")
        if not QUALITY_FLAG.fullmatch(flag):
            raise InputError("invalid quality_flag")
        time = _number(hjd, *HJD_RANGE, "hjd")
        magnitude = _number(mag, *MAG_RANGE, "mag")
        _number(mag_err, 0.0, MAX_MAG_ERR, "mag_err")
        period_days = _number(period, 0.0, MAX_PERIOD_DAYS, "period_days")
        if period_days <= 0:
            raise InputError("period_days must be positive")
        key = (object_id, survey, time)
        if key in seen:
            raise InputError("duplicate observation time for an object and survey")
        seen.add(key)
        entry = objects.get(object_id)
        if entry is None:
            if len(objects) == MAX_OBJECTS:
                raise InputError(f"more than {MAX_OBJECTS} objects")
            entry = objects[object_id] = {"period_days": period_days, SURVEY_A: [], SURVEY_B: [],
                                          "rows": {SURVEY_A: 0, SURVEY_B: 0}}
        elif entry["period_days"] != period_days:
            raise InputError("period_days must be constant for an object")
        rows += 1
        entry["rows"][survey] += 1
        surveys[survey]["rows"] += 1
        if flag == GOOD:
            entry[survey].append((time, magnitude))
            surveys[survey]["good"] += 1
        else:
            surveys[survey]["excluded"] += 1
            excluded_by_flag[flag] = excluded_by_flag.get(flag, 0) + 1
    if not rows:
        raise InputError("no light-curve observations")
    for name, counts in surveys.items():
        if not counts["good"]:
            raise InputError(f"no good-quality observations in survey '{name}'")
        counts["objects_with_good"] = sum(bool(entry[name]) for entry in objects.values())
    return {"objects": objects, "rows": rows, "surveys": surveys,
            "excluded_by_flag": dict(sorted(excluded_by_flag.items()))}


def inventory(table: dict) -> dict:
    """Counts only. No template, error or correlation is computed."""
    return {
        "rows": table["rows"],
        "object_count": len(table["objects"]),
        "object_ids": sorted(table["objects"]),
        "surveys": table["surveys"],
        "excluded_by_flag": table["excluded_by_flag"],
        "excluded_observations": sum(table["excluded_by_flag"].values()),
    }


def phase_bin(time: float, period_days: float) -> int:
    phase = ((time - T0_HJD) % period_days) / period_days
    return min(int(phase * PHASE_BINS), PHASE_BINS - 1)


def _centered_bins(points: list[tuple[float, float]], period_days: float) -> tuple[float, list[list[float]]]:
    center = statistics.median(m for _, m in points)
    bins: list[list[float]] = [[] for _ in range(PHASE_BINS)]
    for time, magnitude in points:
        bins[phase_bin(time, period_days)].append(magnitude - center)
    return center, bins


def pearson(xs: list[float], ys: list[float]) -> float | None:
    """Pearson correlation, or None when it is undefined."""
    n = len(xs)
    if n < 2:
        return None
    mx, my = math.fsum(xs) / n, math.fsum(ys) / n
    sxx = math.fsum((x - mx) ** 2 for x in xs)
    syy = math.fsum((y - my) ** 2 for y in ys)
    if sxx <= 0 or syy <= 0:
        return None
    denom = math.sqrt(sxx) * math.sqrt(syy)
    if denom <= 0 or not math.isfinite(denom):
        return None
    r = math.fsum((x - mx) * (y - my) for x, y in zip(xs, ys)) / denom
    return max(-1.0, min(1.0, r))


def score_object(object_id: str, entry: dict) -> dict:
    """Fit a template on survey A and score it and the flat null on the same survey B observations."""
    period_days = entry["period_days"]
    a, b = entry[SURVEY_A], entry[SURVEY_B]
    result = {"object_id": object_id, "period_days": period_days,
              "survey_a_good": len(a), "survey_b_good": len(b)}
    if not a or not b:
        if not a and not b:
            reason = "no_good_observations"
        else:
            reason = "no_good_survey_a_observations" if not a else "no_good_survey_b_observations"
        return {**result, "status": "unscored", "reason": reason}
    a_center, a_bins = _centered_bins(a, period_days)
    b_center, b_bins = _centered_bins(b, period_days)
    # Pooled fallback: the median of every centered survey A magnitude for this object.
    pooled = statistics.median(v for values in a_bins for v in values)
    template = [statistics.median(values) if values else None for values in a_bins]
    fallback = [i for i, value in enumerate(template) if value is None]
    forecast = [pooled if value is None else value for value in template]
    targets = [(i, v) for i, values in enumerate(b_bins) for v in values]
    template_mae = math.fsum(abs(forecast[i] - v) for i, v in targets) / len(targets)
    null_mae = math.fsum(abs(v) for _, v in targets) / len(targets)
    shared = [i for i in range(PHASE_BINS) if template[i] is not None and b_bins[i]]
    correlation = None
    if len(shared) >= MIN_SHARED_BINS:
        correlation = pearson([template[i] for i in shared], [statistics.median(b_bins[i]) for i in shared])
    if correlation is None:
        reason = "correlation_undefined"
    elif template_mae >= null_mae:
        reason = "template_not_better_than_null"
    elif correlation < CORRELATION_THRESHOLD:
        reason = "correlation_below_threshold"
    else:
        reason = "confirmed"
    return {
        **result, "status": "scored", "reason": reason, "confirmed": reason == "confirmed",
        "survey_a_median_mag": a_center, "survey_b_median_mag": b_center,
        "template_bins": template, "pooled_fallback": pooled, "fallback_bins": fallback,
        "fallback_observations": sum(len(b_bins[i]) for i in fallback),
        "shared_bins": len(shared), "phase_correlation": correlation,
        "template_mae": template_mae, "null_baseline_mae": null_mae, "mae_improvement_mag": null_mae - template_mae,
    }


def analyze(table: dict) -> dict:
    """Score every object with good observations in both surveys and aggregate paired errors."""
    per_object = [score_object(object_id, table["objects"][object_id]) for object_id in sorted(table["objects"])]
    scored = [item for item in per_object if item["status"] == "scored"]
    if not scored:
        raise InputError("no object has good observations in both surveys")
    observations = sum(item["survey_b_good"] for item in scored)
    template_mae = math.fsum(item["template_mae"] * item["survey_b_good"] for item in scored) / observations
    null_mae = math.fsum(item["null_baseline_mae"] * item["survey_b_good"] for item in scored) / observations
    correlations = [item["phase_correlation"] for item in scored if item["phase_correlation"] is not None]
    confirmed = sum(item["confirmed"] for item in scored)
    return {
        "rule": frozen_rule(),
        "per_object": per_object,
        "coverage": {
            "objects": len(per_object), "scored_objects": len(scored),
            "unscored_objects": len(per_object) - len(scored), "scored_observations": observations,
            "fallback_bins": sum(len(item["fallback_bins"]) for item in scored),
            "fallback_observations": sum(item["fallback_observations"] for item in scored),
        },
        "metrics": {
            "template_mae": template_mae, "null_baseline_mae": null_mae,
            "mae_improvement_mag": null_mae - template_mae,
            "median_phase_correlation": statistics.median(correlations) if correlations else None,
            "confirmed_count": confirmed, "non_confirmed_count": len(scored) - confirmed,
            "unscored_count": len(per_object) - len(scored),
            "excluded_observations": sum(table["excluded_by_flag"].values()),
        },
    }


def check_frozen(params: object) -> dict:
    """Reserved evaluation applies exactly the version 1 rule; any other value is refused."""
    if params != frozen_rule() or not isinstance(params, dict):
        raise InputError("frozen parameters differ from the version 1 decision rule")
    return params


def _emit(report: dict) -> int:
    payload = json.dumps(report, sort_keys=True, allow_nan=False, ensure_ascii=True).encode("ascii")
    if len(payload) > MAX_OUTPUT:
        return 70
    view = memoryview(payload)
    while view:
        written = os.write(1, view)
        if written <= 0:
            return 70
        view = view[written:]
    return 0


def main(mode: str, *params: str) -> int:
    from workers._fixture_worker import _install_isolation

    try:
        _install_isolation()
    except (OSError, ValueError, AttributeError):
        return 77
    expected_args = {"inventory": 1, "development": 1, "reserved_eval": 3}
    if expected_args.get(mode) != len(params) or not SHA256.fullmatch(params[0]):
        return 64
    raw = sys.stdin.buffer.read(MAX_BYTES + 1)
    digest = hashlib.sha256(raw).hexdigest()
    if len(raw) > MAX_BYTES or digest != params[0]:
        return 65
    try:
        if mode == "reserved_eval":
            # The reserved sample must be different bytes from the development sample.
            if not SHA256.fullmatch(params[1]) or digest == params[1]:
                return 65
            check_frozen(json.loads(params[2]))
        table = read_rows(raw)
        report = inventory(table) if mode == "inventory" else analyze(table)
        if mode == "development":
            report["inventory"] = inventory(table)
        if mode == "reserved_eval":
            report["inventory"] = inventory(table)
            report["development_dataset_sha256"] = params[1]
        report["dataset_sha256"] = digest
        report["bytes"] = len(raw)
    except (ValueError, OverflowError, csv.Error, RecursionError):
        return 66
    return _emit(report)
