"""Isolated computations on the fixed CAMELS-KR development gauge and the separately prepared reserved gauge."""

import calendar
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile

from ._camels_worker import (
    COLUMNS as COLUMNS, MEMBER_BYTES, MEMBER_SHA256, RESERVED_MAX_BYTES, RESERVED_YEARS, TEST_YEAR, TRAIN_YEARS,
)


class PilotError(RuntimeError):
    """The development inventory or analysis could not return a verified report."""


def _count(value: object) -> bool:
    return type(value) is int and value >= 0


def _measurement(value: object) -> bool:
    if type(value) is int:
        return 0 <= value <= 2**63
    return type(value) is float and math.isfinite(value) and 0 <= value <= sys.float_info.max


def _same_number(actual: object, expected: object) -> bool:
    if expected is None:
        return actual is None
    return _measurement(actual) and actual == expected


def _validate_report(report: dict, mode: str, reserved: dict | None = None) -> None:
    fields = {"coverage", "dataset_sha256"}
    if mode == "development":
        fields.update(("metrics", "paired_days", "training_monthly_medians", "training_pooled_median",
                       "fallback_months", "fallback_target_days"))
    if mode == "reserved_eval":
        fields.update(("metrics", "paired_days", "frozen_monthly_medians", "frozen_pooled_median",
                       "fallback_months", "fallback_target_days"))
    digest = reserved["sha256"] if mode == "reserved_eval" else MEMBER_SHA256
    if not isinstance(report, dict) or report.keys() != fields or report["dataset_sha256"] != digest:
        raise PilotError("Unexpected CAMELS-KR worker report or dataset identity.")
    periods = ((("reserved_evaluation", RESERVED_YEARS),) if mode == "reserved_eval"
               else (("training", TRAIN_YEARS), ("development_test", (TEST_YEAR,))))
    coverage = report["coverage"]
    if not isinstance(coverage, dict) or coverage.keys() != {name for name, _ in periods}:
        raise PilotError("Invalid CAMELS-KR coverage periods.")
    counts = {"expected_days", "present_days", "observed_days", "missing_dates", "missing_values"}
    for name, years in periods:
        calendar_days = [sum(calendar.monthrange(y, m)[1] for y in years) for m in range(1, 13)]
        expected = sum(calendar_days)
        period = coverage[name]
        if not isinstance(period, dict) or period.keys() != counts | {"observed_days_by_month"}:
            raise PilotError("Invalid CAMELS-KR coverage fields.")
        months = period["observed_days_by_month"]
        if not all(_count(period[k]) for k in counts) or period["expected_days"] != expected:
            raise PilotError("Invalid CAMELS-KR daily counts.")
        if (not isinstance(months, list) or len(months) != 12
                or not all(_count(m) and m <= days for m, days in zip(months, calendar_days))):
            raise PilotError("Invalid CAMELS-KR monthly counts.")
        if (period["missing_dates"] + period["present_days"] != expected
                or period["observed_days"] + period["missing_values"] != period["present_days"]
                or sum(months) != period["observed_days"]):
            raise PilotError("Inconsistent CAMELS-KR observation counts.")
    if mode == "inventory":
        return
    if mode == "reserved_eval":
        _validate_reserved(report, reserved)
        return
    training = coverage["training"]["observed_days_by_month"]
    test = coverage["development_test"]
    medians = report["training_monthly_medians"]
    fallback = [month for month, n in enumerate(training, 1) if n == 0]
    metrics = report["metrics"]
    paired = report["paired_days"]
    if not _count(paired) or not paired or paired != test["observed_days"] or not any(training):
        raise PilotError("Inconsistent CAMELS-KR training or paired test counts.")
    if (not _measurement(report["training_pooled_median"]) or not isinstance(medians, list)
            or len(medians) != 12 or not all(_measurement(v) if n else v is None for v, n in zip(medians, training))):
        raise PilotError("Invalid CAMELS-KR fitted medians.")
    if (report["fallback_months"] != fallback or not all(_count(m) for m in report["fallback_months"])
            or not _count(report["fallback_target_days"])
            or report["fallback_target_days"] != sum(test["observed_days_by_month"][m - 1] for m in fallback)):
        raise PilotError("Inconsistent CAMELS-KR fallback counts.")
    if (not isinstance(metrics, dict) or metrics.keys() != {"monthly_median_mae", "pooled_median_mae"}
            or not all(_measurement(v) for v in metrics.values())):
        raise PilotError("Invalid CAMELS-KR error metrics.")


def _validate_reserved(report: dict, frozen: dict) -> None:
    target = report["coverage"]["reserved_evaluation"]
    monthly, pooled = frozen["monthly"], frozen["pooled"]
    fallback = [month for month, value in enumerate(monthly, 1) if value is None]
    # The echoed predictors must be exactly the frozen development medians: no refit on reserved days.
    echoed_monthly = report["frozen_monthly_medians"]
    if (not isinstance(echoed_monthly, list) or len(echoed_monthly) != 12
            or not all(_same_number(a, b) for a, b in zip(echoed_monthly, monthly))
            or not _same_number(report["frozen_pooled_median"], pooled)):
        raise PilotError("CAMELS-KR reserved evaluation did not use the frozen development predictors.")
    paired = report["paired_days"]
    if not _count(paired) or not paired or paired != target["observed_days"]:
        raise PilotError("Inconsistent CAMELS-KR reserved paired counts.")
    if (report["fallback_months"] != fallback or not _count(report["fallback_target_days"])
            or report["fallback_target_days"] != sum(target["observed_days_by_month"][m - 1] for m in fallback)):
        raise PilotError("Inconsistent CAMELS-KR reserved fallback counts.")
    metrics = report["metrics"]
    if (not isinstance(metrics, dict) or metrics.keys() != {"monthly_median_mae", "pooled_median_mae"}
            or not all(_measurement(v) for v in metrics.values())):
        raise PilotError("Invalid CAMELS-KR reserved error metrics.")


def frozen_development_predictors(result: dict) -> dict:
    """Extract the exact fitted medians recorded by an accepted development run."""
    monthly = result.get("training_monthly_medians")
    pooled = result.get("training_pooled_median")
    if (not isinstance(monthly, list) or len(monthly) != 12 or not _measurement(pooled)
            or not all(value is None or _measurement(value) for value in monthly)
            or all(value is None for value in monthly)):
        raise PilotError("The development run does not record valid frozen medians.")
    return {"monthly": monthly, "pooled": pooled}


def method_identity() -> dict:
    """Bind the computation, data contract, launcher and Linux isolation implementation."""
    root = Path(__file__).resolve().parent
    sources = {
        f"workers/{name}": hashlib.sha256((root / name).read_bytes()).hexdigest()
        for name in ("camels_kr.py", "_camels_worker.py", "_fixture_worker.py")
    }
    canonical = json.dumps(sources, sort_keys=True, separators=(",", ":")).encode("ascii")
    return {
        "id": "oal.camels_kr.monthly_median", "version": "1",
        "sha256": hashlib.sha256(canonical).hexdigest(), "files": sources,
    }


def _execute(raw: bytes, mode: str, frozen: dict | None = None) -> dict:
    params: list[str] = []
    expected = None
    if mode == "reserved_eval":
        digest = hashlib.sha256(raw).hexdigest()
        if len(raw) > RESERVED_MAX_BYTES or digest == MEMBER_SHA256:
            raise PilotError("Expected a separately prepared reserved gauge, not the development member.")
        expected = {**frozen_development_predictors(
            {"training_monthly_medians": frozen["monthly"], "training_pooled_median": frozen["pooled"]}),
            "sha256": digest}
        params = [digest, json.dumps({"monthly": expected["monthly"], "pooled": expected["pooled"]},
                                     allow_nan=False, separators=(",", ":"))]
    elif len(raw) != MEMBER_BYTES or hashlib.sha256(raw).hexdigest() != MEMBER_SHA256:
        raise PilotError("Expected the pinned CAMELS-KR v1.1 development member for gauge 1001620.")
    if sys.platform != "linux" or sys.implementation.name != "cpython":
        raise PilotError("CAMELS-KR execution requires Linux, CPython and libseccomp.so.2.")
    # Isolated mode ignores PYTHONPATH and cwd. Add only the framework's installed location.
    launcher = ("import os, sys; sys.path.insert(0, sys.argv[1]); "
                "from workers._camels_worker import main; os._exit(main(*sys.argv[2:]))")
    args = [sys.executable, "-I", "-S", "-B", "-c", launcher, str(Path(__file__).resolve().parents[1]), mode,
            *params]
    try:
        with tempfile.TemporaryFile() as output:
            process = subprocess.run(args, input=raw, stdout=output, stderr=subprocess.DEVNULL, close_fds=True,
                                     cwd="/", env={}, timeout=5, check=False)
            if process.returncode == 77:
                raise PilotError("Could not activate CAMELS-KR worker isolation.")
            if process.returncode:
                raise PilotError(f"CAMELS-KR worker produced no report (exit {process.returncode}).")
            output.seek(0)
            payload = output.read(8193)
    except subprocess.TimeoutExpired as exc:
        raise PilotError("CAMELS-KR worker exceeded its wall-time limit.") from exc
    except OSError as exc:
        raise PilotError("Could not execute CAMELS-KR worker.") from exc
    if len(payload) > 8192:
        raise PilotError("CAMELS-KR worker output exceeded its file-size budget.")
    try:
        report = json.loads(payload)
    except (UnicodeDecodeError, ValueError) as exc:
        raise PilotError("Invalid CAMELS-KR worker JSON.") from exc
    _validate_report(report, mode, expected)
    return report


def inspect_development(raw: bytes) -> dict:
    """Inventory the two development periods without fitting or scoring a predictor."""
    return _execute(raw, "inventory")


def run_development(raw: bytes) -> dict:
    """Fit the fixed predictors on 2016–2019 and score them on same-gauge 2020 observations."""
    return _execute(raw, "development")


def evaluate_reserved(raw: bytes, frozen: dict) -> dict:
    """Score frozen development predictors on the reserved gauge's 2021–2022 observations, without refitting."""
    return _execute(raw, "reserved_eval", frozen)
