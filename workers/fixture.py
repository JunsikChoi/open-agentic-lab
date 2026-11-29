"""Reproducibility check for the bundled synthetic dataset."""

import hashlib
import json
import math
import subprocess
import sys
import tempfile
from importlib.resources import as_file, files


class FixtureError(RuntimeError):
    """The fixture could not produce a verified result."""


def run_fixture() -> dict:
    """Run the fixed comparison without access to a lab, a network or a provider."""
    if sys.platform != "linux" or sys.implementation.name != "cpython":
        raise FixtureError("The fixture requires Linux, CPython and libseccomp.so.2.")

    worker = files("workers").joinpath("_fixture_worker.py")
    try:
        with files("examples").joinpath("demo.csv").open("rb") as source:
            data = source.read(4097)
        if len(data) > 4096:
            raise FixtureError("The bundled fixture exceeds its input limit.")
        with as_file(worker) as program, tempfile.TemporaryFile() as result:
            method_digest = hashlib.sha256(program.read_bytes()).hexdigest()
            proc = subprocess.run(
                [sys.executable, "-I", "-S", "-B", str(program.resolve())],
                input=data,
                stdout=result,
                stderr=subprocess.DEVNULL,
                env={},
                cwd="/",
                close_fds=True,
                timeout=5,
                check=False,
            )
            if proc.returncode == 77:
                raise FixtureError("Cannot activate fixture isolation. Linux with libseccomp.so.2 is required.")
            if proc.returncode == 65:
                raise FixtureError("Fixture bytes differ from the reviewed synthetic dataset.")
            if proc.returncode != 0:
                raise FixtureError(f"Fixture stopped without a result (exit {proc.returncode}).")
            result.seek(0)
            payload = result.read(8193)
    except subprocess.TimeoutExpired as exc:
        raise FixtureError("Fixture exceeded its wall-time limit.") from exc
    except OSError as exc:
        raise FixtureError("Could not load or execute the bundled fixture.") from exc

    if len(payload) > 8192:
        raise FixtureError("Fixture exceeded its output limit.")
    try:
        report = json.loads(payload)
        if set(report) != {"row_count", "metrics", "dataset_sha256"}:
            raise FixtureError("Fixture output has unexpected fields.")
        if type(report["row_count"]) is not int or report["row_count"] != 10:
            raise FixtureError("Fixture output has an unexpected sample count.")
        if set(report["metrics"]) != {"prediction_mae", "baseline_mae"} or any(
            type(value) not in (int, float) or not math.isfinite(value) or value < 0
            for value in report["metrics"].values()
        ):
            raise FixtureError("Fixture output contains invalid metrics.")
        if report["dataset_sha256"] != hashlib.sha256(data).hexdigest():
            raise FixtureError("Returned dataset digest differs from the supplied fixture.")
    except (ValueError, KeyError, TypeError) as exc:
        raise FixtureError("Could not verify fixture output.") from exc
    return {
        "schema_version": 1,
        "evidence_class": "demo",
        **report,
        "manifest": {
            "identifier": "oal.demo.v1",
            "version": "1",
            "kind": "demo",
            "source": "examples/demo.csv",
            "provider": "Open Agentic Lab",
            "license": "MIT",
            "observation_type": "simulated",
            "sha256": report["dataset_sha256"],
            "units": dict.fromkeys(("observed", "predicted", "baseline"), "dimensionless"),
            "split": "All fixture rows; no model fitting or independent holdout.",
        },
        "method": {
            "id": "oal.fixture.mae",
            "version": "1",
            "sha256": method_digest,
            "source": "workers/_fixture_worker.py",
            "description": "Mean absolute error of each prediction column against the synthetic target.",
        },
        "environment": {
            "implementation": sys.implementation.name,
            "python": sys.version.split()[0],
            "platform": sys.platform,
            "isolation": "Linux seccomp allowlist and per-process resource limits",
        },
        "limitations": [
            "Every row is fabricated. Metrics illustrate software behavior only.",
            "There is no sampling population, uncertainty estimate or independent validation.",
        ],
    }
