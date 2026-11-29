"""Fixed development calculation for one CAMELS-KR streamflow gauge."""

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


def read_observations(raw: bytes) -> dict[date, float | None]:
    """Read area-normalized discharge in the development window. Blank entries are missing."""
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
        if day.year not in TRAIN_YEARS and day.year != TEST_YEAR:
            continue
        flow = float(row[2]) if row[2] else None
        if flow is not None and (not math.isfinite(flow) or flow < 0):
            raise ValueError("specific discharge must be a nonnegative finite number or blank")
        observations[day] = flow
    return observations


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


def main(mode: str) -> int:
    from workers._fixture_worker import _install_isolation

    try:
        _install_isolation()
    except (OSError, ValueError, AttributeError):
        return 77
    raw = sys.stdin.buffer.read(MEMBER_BYTES + 1)
    digest = hashlib.sha256(raw).hexdigest()
    if len(raw) != MEMBER_BYTES or digest != MEMBER_SHA256:
        return 65
    if mode not in ("inventory", "development"):
        return 64
    try:
        observations = read_observations(raw)
        report = analyze(observations, score=mode == "development")
        report["dataset_sha256"] = digest
        payload = json.dumps(report, sort_keys=True, allow_nan=False).encode("ascii")
    except (ValueError, OverflowError, csv.Error):
        return 66
    return 0 if os.write(1, payload) == len(payload) else 70
