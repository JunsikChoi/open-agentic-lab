"""Isolated computations on the fixed CAMELS-KR development gauge."""

import calendar
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from ._camels_worker import MEMBER_BYTES, MEMBER_SHA256, TEST_YEAR, TRAIN_YEARS


class PilotError(RuntimeError):
    """The development inventory or analysis could not return a verified report."""


def _count(value: object) -> bool:
    return type(value) is int and value >= 0


def _measurement(value: object) -> bool:
    return type(value) in (int, float) and 0 <= value <= sys.float_info.max


def _validate_report(report: dict, mode: str) -> None:
    fields = {"coverage", "dataset_sha256"}
    if mode == "development":
        fields.update(("metrics", "paired_days", "training_monthly_medians", "training_pooled_median",
                       "fallback_months", "fallback_target_days"))
    if not isinstance(report, dict) or report.keys() != fields or report["dataset_sha256"] != MEMBER_SHA256:
        raise PilotError("Unexpected CAMELS-KR worker report or dataset identity.")
    coverage = report["coverage"]
    if not isinstance(coverage, dict) or coverage.keys() != {"training", "development_test"}:
        raise PilotError("Invalid CAMELS-KR coverage periods.")
    counts = {"expected_days", "present_days", "observed_days", "missing_dates", "missing_values"}
    for name, years in (("training", TRAIN_YEARS), ("development_test", (TEST_YEAR,))):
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


def _execute(raw: bytes, mode: str) -> dict:
    if len(raw) != MEMBER_BYTES or hashlib.sha256(raw).hexdigest() != MEMBER_SHA256:
        raise PilotError("Expected the pinned CAMELS-KR v1.1 development member for gauge 1001620.")
    if sys.platform != "linux" or sys.implementation.name != "cpython":
        raise PilotError("CAMELS-KR execution requires Linux, CPython and libseccomp.so.2.")
    # Isolated mode ignores PYTHONPATH and cwd. Add only the framework's installed location.
    launcher = ("import os, sys; sys.path.insert(0, sys.argv[1]); "
                "from workers._camels_worker import main; os._exit(main(sys.argv[2]))")
    args = [sys.executable, "-I", "-S", "-B", "-c", launcher, str(Path(__file__).resolve().parents[1]), mode]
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
    _validate_report(report, mode)
    return report


def inspect_development(raw: bytes) -> dict:
    """Inventory the two development periods without fitting or scoring a predictor."""
    return _execute(raw, "inventory")


def run_development(raw: bytes) -> dict:
    """Fit the fixed predictors on 2016–2019 and score them on same-gauge 2020 observations."""
    return _execute(raw, "development")
