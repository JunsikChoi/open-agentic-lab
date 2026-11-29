"""Fixed development calculation and frozen reserved-gauge evaluation for CAMELS-KR streamflow."""

import calendar
import csv
from datetime import date
import hashlib
import io
import json
import math
import os
import statistics
import sys


MEMBER_SHA256 = "646e7b1ef6c8d61b39679187925f8c83ca0392aa4fbc0476b2d29391ec80acde"
MEMBER_BYTES = 381533
COLUMNS = ["date", "discharge_vol", "discharge_spec", "water_level"]
TRAIN_YEARS = range(2016, 2020)
TEST_YEAR = 2020
RESERVED_YEARS = range(2021, 2023)
RESERVED_MAX_BYTES = 4 * 1024 * 1024


def read_observations(raw: bytes, years: tuple[int, ...] | None = None) -> dict[date, float | None]:
    """Read area-normalized discharge in the given years (default: development). Blanks are missing."""
    keep = (*TRAIN_YEARS, TEST_YEAR) if years is None else years
    reader = csv.reader(io.StringIO(raw.decode("utf-8"), newline=""), strict=True)
    if next(reader, None) != COLUMNS:
        raise ValueError("unexpected CAMELS-KR hydrological header")
    observations = {}
    previous = date.min
    for row in reader:
        if len(row) != len(COLUMNS):
            raise ValueError("unexpected CAMELS-KR column count")
        day = date.fromisoformat(row[0])
        if day.isoformat() != row[0] or day <= previous:
            raise ValueError("expected unique, increasing ISO calendar dates")
        previous = day
        if day.year not in keep:
            continue
        flow = float(row[2]) if row[2] else None
        if flow is not None and (not math.isfinite(flow) or flow < 0):
            raise ValueError("specific discharge must be a nonnegative finite number or blank")
        observations[day] = flow
    return observations


def _coverage(observations: dict[date, float | None], years) -> dict:
    expected = sum(365 + calendar.isleap(y) for y in years)
    present = observed = 0
    by_month = [0] * 12
    for day, flow in observations.items():
        if day.year not in years:
            continue
        present += 1
        if flow is not None:
            observed += 1
            by_month[day.month - 1] += 1
    return {"expected_days": expected, "present_days": present, "observed_days": observed,
            "missing_dates": expected - present, "missing_values": present - observed,
            "observed_days_by_month": by_month}


def frozen_predictors(params: object) -> tuple[list[float | None], float]:
    """Validate the exact development medians; nothing is refit from reserved observations."""
    if not isinstance(params, dict) or params.keys() != {"monthly", "pooled"}:
        raise ValueError("expected frozen monthly and pooled medians")
    monthly, pooled = params["monthly"], params["pooled"]

    def measurement(value):
        return type(value) in (int, float) and math.isfinite(value) and value >= 0

    if (not isinstance(monthly, list) or len(monthly) != 12 or not measurement(pooled)
            or not all(value is None or measurement(value) for value in monthly)):
        raise ValueError("invalid frozen development medians")
    return monthly, pooled


def evaluate_frozen(observations: dict[date, float | None], monthly: list[float | None], pooled: float) -> dict:
    """Score the frozen predictors on every observed reserved day, without fitting anything."""
    targets = [(day.month, flow) for day, flow in observations.items()
               if day.year in RESERVED_YEARS and flow is not None]
    if not targets:
        raise ValueError("no observed reserved evaluation days")
    forecasts = [pooled if value is None else value for value in monthly]
    fallback = [i for i, value in enumerate(monthly, 1) if value is None]
    return {
        "coverage": {"reserved_evaluation": _coverage(observations, RESERVED_YEARS)},
        "frozen_monthly_medians": monthly,
        "frozen_pooled_median": pooled,
        "fallback_months": fallback,
        "fallback_target_days": sum(m in fallback for m, _ in targets),
        "paired_days": len(targets),
        "metrics": {
            "monthly_median_mae": math.fsum(abs(forecasts[m - 1] - q) for m, q in targets) / len(targets),
            "pooled_median_mae": math.fsum(abs(pooled - q) for _, q in targets) / len(targets),
        },
    }


def analyze(observations: dict[date, float | None], *, score: bool) -> dict:
    """Compare fixed predictors on all observed 2020 days using earlier measurements only."""
    training = [[] for _ in range(12)]
    targets = []
    coverage = {}
    for name, years in (("training", TRAIN_YEARS), ("development_test", (TEST_YEAR,))):
        expected = sum(365 + calendar.isleap(y) for y in years)
        present = observed = 0
        by_month = [0] * 12
        for day, flow in observations.items():
            if day.year not in years:
                continue
            present += 1
            if flow is None:
                continue
            observed += 1
            by_month[day.month - 1] += 1
            if score:
                if name == "training":
                    training[day.month - 1].append(flow)
                else:
                    targets.append((day.month, flow))
        coverage[name] = {
            "expected_days": expected,
            "present_days": present,
            "observed_days": observed,
            "missing_dates": expected - present,
            "missing_values": present - observed,
            "observed_days_by_month": by_month,
        }
    result = {"coverage": coverage}
    if not score:
        return result
    if not any(training):
        raise ValueError("no observed training days")
    if not targets:
        raise ValueError("no observed development test days")
    monthly = [statistics.median(month) if month else None for month in training]
    pooled = statistics.median(value for month in training for value in month)
    forecasts = [pooled if value is None else value for value in monthly]
    fallback = [i for i, value in enumerate(monthly, 1) if value is None]
    result.update(
        training_monthly_medians=monthly,
        training_pooled_median=pooled,
        fallback_months=fallback,
        fallback_target_days=sum(m in fallback for m, _ in targets),
        paired_days=len(targets),
        metrics={
            "monthly_median_mae": math.fsum(abs(forecasts[m - 1] - q) for m, q in targets) / len(targets),
            "pooled_median_mae": math.fsum(abs(pooled - q) for _, q in targets) / len(targets),
        },
    )
    return result


def _reserved(expected: str, frozen: str) -> int:
    raw = sys.stdin.buffer.read(RESERVED_MAX_BYTES + 1)
    digest = hashlib.sha256(raw).hexdigest()
    # The reserved gauge must be the bytes the operator prepared, and never the development member.
    if len(raw) > RESERVED_MAX_BYTES or digest != expected or digest == MEMBER_SHA256:
        return 65
    try:
        monthly, pooled = frozen_predictors(json.loads(frozen))
        report = evaluate_frozen(read_observations(raw, tuple(RESERVED_YEARS)), monthly, pooled)
        report["dataset_sha256"] = digest
        payload = json.dumps(report, sort_keys=True, allow_nan=False).encode("ascii")
    except (ValueError, OverflowError, csv.Error, RecursionError):
        return 66
    return 0 if os.write(1, payload) == len(payload) else 70


def main(mode: str, *params: str) -> int:
    from workers._fixture_worker import _install_isolation

    try:
        _install_isolation()
    except (OSError, ValueError, AttributeError):
        return 77
    if mode == "reserved_eval":
        return _reserved(*params) if len(params) == 2 else 64
    raw = sys.stdin.buffer.read(MEMBER_BYTES + 1)
    digest = hashlib.sha256(raw).hexdigest()
    if len(raw) != MEMBER_BYTES or digest != MEMBER_SHA256:
        return 65
    if mode not in ("inventory", "development") or params:
        return 64
    try:
        observations = read_observations(raw)
        report = analyze(observations, score=mode == "development")
        report["dataset_sha256"] = digest
        payload = json.dumps(report, sort_keys=True, allow_nan=False).encode("ascii")
    except (ValueError, OverflowError, csv.Error):
        return 66
    return 0 if os.write(1, payload) == len(payload) else 70
