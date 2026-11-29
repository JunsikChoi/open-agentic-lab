import hashlib
from importlib.resources import files
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from workers.fixture import FixtureError, run_fixture


class FixtureContractTests(unittest.TestCase):
    def test_unsupported_host_fails_before_launch(self):
        with patch("workers.fixture.sys.platform", "unsupported"), patch("workers.fixture.subprocess.run") as launch:
            with self.assertRaisesRegex(FixtureError, "requires Linux"):
                run_fixture()
            launch.assert_not_called()

    def test_caller_cannot_choose_source_or_method(self):
        with self.assertRaises(TypeError):
            run_fixture(source="external.csv")


@unittest.skipUnless(sys.platform == "linux" and sys.implementation.name == "cpython", "Linux CPython fixture")
class IsolatedFixtureTests(unittest.TestCase):
    def test_repeatable_goldens_and_provenance(self):
        first = run_fixture()
        self.assertEqual(first, run_fixture())
        self.assertEqual(first["dataset_sha256"], "efc7402c4a4aa2f6eaa72220b913f37c308816dd489b04db9594895b5ba15d7b")
        self.assertEqual(first["metrics"], {"prediction_mae": 0.7, "baseline_mae": 1.7})
        self.assertEqual(first["row_count"], 10)
        self.assertEqual(first["evidence_class"], "demo")
        self.assertEqual(first["manifest"]["kind"], "demo")
        self.assertEqual(first["manifest"]["sha256"], first["dataset_sha256"])
        source = files("workers").joinpath("_fixture_worker.py").read_bytes()
        self.assertEqual(first["method"]["sha256"], hashlib.sha256(source).hexdigest())

    def test_changed_fixture_is_rejected_by_worker(self):
        with tempfile.TemporaryDirectory() as root:
            Path(root, "demo.csv").write_bytes(b"observed,predicted,baseline\n1,2,3\n")
            with patch("workers.fixture.files", side_effect=lambda pkg: Path(root) if pkg == "examples" else files(pkg)):
                with self.assertRaisesRegex(FixtureError, "differ"):
                    run_fixture()

    def test_kernel_denies_file_and_socket_creation_after_setup(self):
        # A disposable child checks both denials without accessing a lab file or contacting any host.
        probe = """
import errno, os, socket
from workers._fixture_worker import _install_isolation
_install_isolation()
for operation in (lambda: os.open('/dev/null', os.O_RDONLY), socket.socket):
    try:
        operation()
    except PermissionError as error:
        if error.errno != errno.EPERM:
            os._exit(2)
    else:
        os._exit(1)
os._exit(0)
"""
        child = subprocess.run(
            [sys.executable, "-S", "-B", "-c", probe],
            cwd=Path(__file__).resolve().parents[1],
            env={},
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=5,
        )
        self.assertEqual(child.returncode, 0, child.stderr.decode("utf-8", errors="replace"))

    def test_isolation_failure_and_timeout_do_not_emit_results(self):
        with patch("workers.fixture.subprocess.run", return_value=subprocess.CompletedProcess([], 77)):
            with self.assertRaisesRegex(FixtureError, "activate fixture isolation"):
                run_fixture()
        with patch("workers.fixture.subprocess.run", side_effect=subprocess.TimeoutExpired([], 5)):
            with self.assertRaisesRegex(FixtureError, "wall-time"):
                run_fixture()
