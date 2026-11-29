"""Invented daily measurements for the fixed CAMELS-KR method. No network or gauge data."""

import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from workers import camels_kr
from workers._camels_worker import analyze, read_observations


HEADER = b"date,discharge_vol,discharge_spec,water_level\n"


def rows(values: list[tuple[str, str]]) -> bytes:
    # Deliberately distinct volume/level columns to catch a wrong-column regression.
    return HEADER + "".join(f"{day},917,{q},83\n" for day, q in values).encode("ascii")


SAMPLE = rows([
    ("2015-12-31", "999"), ("2016-02-01", "0"), ("2016-02-02", "4"), ("2018-02-01", "2"),
    ("2019-03-01", "10"), ("2019-03-02", "12"), ("2019-04-01", ""),
    ("2020-01-01", "4"), ("2020-02-29", "0"), ("2020-03-01", "5"), ("2020-03-02", ""),
    ("2021-01-01", "999"),
])


class DevelopmentCalculationTests(unittest.TestCase):
    def test_calendar_coverage_inventory_and_paired_mae(self):
        values = read_observations(SAMPLE)
        with patch("workers._camels_worker.statistics.median", side_effect=AssertionError):
            inventory = analyze(values, score=False)
        self.assertEqual(inventory.keys(), {"coverage"})
        training, evaluation = [inventory["coverage"][n] for n in ("training", "development_test")]
        self.assertEqual((training["expected_days"], training["observed_days"],
                          training["missing_dates"], training["missing_values"]), (1461, 5, 1455, 1))
        self.assertEqual((evaluation["expected_days"], evaluation["observed_days"],
                          evaluation["missing_dates"], evaluation["missing_values"]), (366, 3, 362, 1))
        result = analyze(values, score=True)
        self.assertEqual(result["coverage"], inventory["coverage"])
        self.assertEqual(result["paired_days"], 3)
        self.assertEqual(result["training_pooled_median"], 4)
        self.assertEqual(result["training_monthly_medians"][:3], [None, 2, 11])
        self.assertEqual(result["fallback_months"], [1, *range(4, 13)])
        self.assertEqual(result["fallback_target_days"], 1)
        # January uses pooled=4, leap day uses Feb=2, March uses median(10,12)=11.
        self.assertEqual(result["metrics"], {"monthly_median_mae": 8 / 3, "pooled_median_mae": 5 / 3})

    def test_no_training_or_target_fails_without_a_score(self):
        for records, reason in [([("2020-11-01", "7")], "training"),
                                ([("2016-03-01", "5"), ("2020-11-01", "")], "test")]:
            values = read_observations(rows(records))
            with self.subTest(reason=reason), self.assertRaisesRegex(ValueError, reason):
                analyze(values, score=True)
            self.assertEqual(analyze(values, score=False).keys(), {"coverage"})

    def test_invalid_header_values_dates_and_shape_fail_closed(self):
        bad = [
            HEADER.replace(b"discharge_spec", b"computed_discharge"),
            rows([("2017-02-29", "1")]), rows([("2016-01-01", "NaN")]), rows([("2020-03-01", "inf")]),
            rows([("2016-01-01", "-1")]), rows([("2016-01-01", "NA")]),
            rows([("2016-01-01", ""), ("2016-01-01", "1")]),
            rows([("2016-01-02", "2"), ("2016-01-01", "1")]), HEADER + b"2016-01-01,12,3\n",
        ]
        for raw in bad:
            with self.subTest(raw=raw[-50:]), self.assertRaises(ValueError):
                read_observations(raw)

    def test_both_entrypoints_reject_another_member_before_launch(self):
        with patch("workers.camels_kr.subprocess.run") as launch:
            for call in (camels_kr.run_development, camels_kr.inspect_development):
                for raw in (SAMPLE, b"0" * camels_kr.MEMBER_BYTES):
                    with self.assertRaisesRegex(camels_kr.PilotError, "pinned"):
                        call(raw)
            launch.assert_not_called()

    def test_method_binds_parser_limits_and_launcher(self):
        identity = camels_kr.method_identity()
        root = Path(__file__).resolve().parents[1]
        sources = identity["files"]
        self.assertEqual(set(sources), {"workers/camels_kr.py", "workers/_camels_worker.py",
                                        "workers/_fixture_worker.py"})
        for path, digest in sources.items():
            self.assertEqual(hashlib.sha256((root / path).read_bytes()).hexdigest(), digest)
        encoded = json.dumps(sources, sort_keys=True, separators=(",", ":")).encode("ascii")
        self.assertEqual(hashlib.sha256(encoded).hexdigest(), identity["sha256"])

    def test_worker_isolation_failure_and_elapsed_budget_fail_closed(self):
        digest = hashlib.sha256(SAMPLE).hexdigest()
        with (patch.object(camels_kr, "MEMBER_BYTES", len(SAMPLE)),
              patch.object(camels_kr, "MEMBER_SHA256", digest),
              patch.object(sys, "platform", "linux"),
              patch("workers.camels_kr.subprocess.run") as launch):
            launch.return_value = subprocess.CompletedProcess([], 77)
            with self.assertRaisesRegex(camels_kr.PilotError, "activate"):
                camels_kr.run_development(SAMPLE)
            self.assertEqual(launch.call_args.kwargs["env"], {})
            self.assertTrue(launch.call_args.kwargs["close_fds"])
            launch.side_effect = subprocess.TimeoutExpired([], 5)
            with self.assertRaisesRegex(camels_kr.PilotError, "wall-time"):
                camels_kr.run_development(SAMPLE)

    def test_malformed_worker_reports_are_rejected(self):
        def corrupt(report, path, value):
            for key in path[:-1]:
                report = report[key]
            report[path[-1]] = value

        for path, value in [
            (["dataset_sha256"], "another"), (["coverage"], None), (["paired_days"], 2),
            (["metrics", "monthly_median_mae"], float("nan")), (["metrics", "pooled_median_mae"], "4.0"),
            (["training_monthly_medians", 0], 0), (["fallback_months"], []),
            (["coverage", "training", "observed_days_by_month"], [9] * 12),
        ]:
            report = analyze(read_observations(SAMPLE), score=True)
            report["dataset_sha256"] = camels_kr.MEMBER_SHA256
            camels_kr._validate_report(report, "development")
            corrupt(report, path, value)
            with self.subTest(path=path), self.assertRaises(camels_kr.PilotError):
                camels_kr._validate_report(report, "development")


@unittest.skipUnless(sys.platform == "linux" and sys.implementation.name == "cpython", "Linux CPython")
class IsolatedDevelopmentTests(unittest.TestCase):
    def test_both_production_worker_modes_with_a_synthetic_test_pin(self):
        # An isolated test install changes only the two data constants. This exercises
        # both production entry points, including the child's digest check and seccomp.
        digest = hashlib.sha256(SAMPLE).hexdigest()
        with tempfile.TemporaryDirectory() as tmp:
            workers = Path(tmp, "workers")
            workers.mkdir()
            for name in ("__init__.py", "camels_kr.py", "_camels_worker.py", "_fixture_worker.py"):
                shutil.copy(Path(camels_kr.__file__).with_name(name), workers)
            with (workers / "_camels_worker.py").open("a") as f:
                f.write(f"\nMEMBER_BYTES = {len(SAMPLE)}\nMEMBER_SHA256 = {digest!r}\n")
            probe = """
import json, sys
from workers.camels_kr import inspect_development, run_development
raw = sys.stdin.buffer.read()
print(json.dumps([inspect_development(raw), run_development(raw)]))
"""
            result = subprocess.run([sys.executable, "-S", "-B", "-c", probe], input=SAMPLE, cwd=tmp, env={},
                                    capture_output=True, timeout=15, check=True)
        inventory, scored = json.loads(result.stdout)
        self.assertEqual(inventory["coverage"], scored["coverage"])
        self.assertEqual(scored["metrics"]["pooled_median_mae"], 5 / 3)
        self.assertNotIn("metrics", inventory)
