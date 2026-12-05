"""Repository invariants: static linter mutation tests and runtime behaviour pins.

Static rules (N01–N08, N15–N17, N20–N21) live in ``scripts/check_repo_invariants.py``; each is proven
here against synthetic violations and fail-closed inputs. Runtime rules are tested directly:
N09 domain scope, N10 append-only tables, N11 security headers, N12 API surface and write guard,
N13 CLI surface, N14 offline test suite, N18 CI gates. Synthetic secrets and missing references are
assembled at runtime so this file never matches the rules it tests.
"""

from __future__ import annotations

import argparse
import ast
import contextlib
import importlib.util
import io
import json
import os
import re
import socket
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import tests
from apps.api.server import LabHandler
from apps.cli.__main__ import parser as cli_parser
from packages.discovery.arxiv import ArxivLookup
from packages.discovery.metadata import MetadataLookup
from packages.research_core import domains
from packages.research_core.store import DOMAINS, Store
from tests.test_dashboard import WireRequest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "check_repo_invariants.py"


def _load_module():
    spec = importlib.util.spec_from_file_location("check_repo_invariants", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["check_repo_invariants"] = module
    spec.loader.exec_module(module)
    return module


inv = _load_module()

SRC = "apps/dashboard/web/src"
CLEAN_FILES = {
    "pyproject.toml": '[project]\nname = "fixture"\ndependencies = []\n',
    "apps/__init__.py": "",
    "packages/__init__.py": "",
    "workers/__init__.py": "",
    "scripts/tool.py": "import json\nfrom pathlib import Path\n",
    "tests/__init__.py": "",
    f"{SRC}/index.css": "body { word-break: keep-all }\n.num { font-variant-numeric: tabular-nums }\n",
    f"{SRC}/api.ts": "export const health = () => fetch('/api/v1/health');\n",
    "apps/portal/portal.js": "document.documentElement.classList.add('js');\n",
    "README.md": "# Readme\n",
    "AGENTS.md": "# Agents\n",
    "SECURITY.md": "# Security\n",
    "CONTRIBUTING.md": "# Contributing\n",
    "LICENSE": "MIT\n",
}
FIXTURE_BUDGET = {"README.md": 1000, "AGENTS.md": 1000, "SECURITY.md": 1000, "CONTRIBUTING.md": 1000}


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False,
                          cwd=ROOT)


class RealRepositoryTests(unittest.TestCase):
    def test_real_repository_is_clean(self) -> None:
        result = _run()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("0 violations", result.stdout)

    def test_cli_usage_error_and_violation_exit_codes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(_run("--root", str(Path(tmp) / "absent")).returncode, 2)
            result = _run("--root", tmp)
            self.assertEqual(result.returncode, 1)
            self.assertIn("[missing-source]", result.stderr)
            self.assertRegex(result.stderr, r"(?m)^apps:1: \[missing-source\] required path is missing$")

    def test_baselines_are_pinned_to_head(self) -> None:
        # The ratchets must be exact so lowering one is a reviewed diff, not drift.
        files, _ = inv.collect(ROOT)
        self.assertEqual(inv.raw_control_counts(ROOT, files), inv.RAW_CONTROL_BASELINE)
        self.assertEqual(len(inv.LEGACY_KNOWN_BROKEN_REFS), 2)
        tracked = inv.git_tracked(ROOT)
        self.assertIsNotNone(tracked)
        for rel in inv.REQUIRED_DOCS:
            self.assertIn(rel, tracked)


class FixtureCase(unittest.TestCase):
    """A minimal clean tree; tests add one violation at a time."""

    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for rel, text in CLEAN_FILES.items():
            self.write(rel, text)
        self.enterContext(mock.patch.object(inv, "DOC_BUDGET", dict(FIXTURE_BUDGET)))
        self.enterContext(mock.patch.object(inv, "RAW_CONTROL_BASELINE", {}))
        self.enterContext(mock.patch.object(inv, "LEGACY_KNOWN_BROKEN_REFS", set()))

    def write(self, rel: str, text: str) -> Path:
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def tracked(self) -> list[str]:
        return sorted(p.relative_to(self.root).as_posix() for p in self.root.rglob("*")
                      if (p.is_file() or p.is_symlink()) and ".git" not in p.relative_to(self.root).parts)

    def check(self) -> list:
        return inv.check(self.root, tracked=self.tracked())

    def hits(self, rule: str) -> list[tuple[str, int]]:
        return [(v.path, v.line) for v in self.check() if v.rule == rule]

    def assertClean(self) -> None:
        self.assertEqual([str(v) for v in self.check()], [])


class FixtureBaselineTests(FixtureCase):
    def test_clean_fixture_has_no_violations(self) -> None:
        self.assertClean()

    def test_main_runs_git_ls_files_on_a_real_checkout(self) -> None:
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)
        subprocess.run(["git", "add", "-A"], cwd=self.root, check=True)
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            self.assertEqual(inv.main(["--root", str(self.root)]), 0, err.getvalue())
        self.assertIn("0 violations", out.getvalue())
        self.write(".env", "TOKEN=1\n")
        subprocess.run(["git", "add", "-f", ".env"], cwd=self.root, check=True)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
            self.assertEqual(inv.main(["--root", str(self.root)]), 1)
        self.assertIn(".env:1: [private-artifact]", err.getvalue())


class FailClosedTests(FixtureCase):
    def test_missing_required_trees_and_files(self) -> None:
        (self.root / "workers" / "__init__.py").unlink()
        (self.root / "workers").rmdir()
        (self.root / "pyproject.toml").unlink()
        found = {(v.path, v.rule) for v in self.check()}
        self.assertIn(("workers", "missing-source"), found)
        self.assertIn(("pyproject.toml", "missing-source"), found)
        self.assertIn(("pyproject.toml", "stdlib-only-runtime"), found)

    def test_required_root_must_be_a_directory(self) -> None:
        (self.root / "scripts" / "tool.py").unlink()
        (self.root / "scripts").rmdir()
        self.write("scripts", "not a directory")
        self.assertIn(("scripts", 1), self.hits("missing-source"))

    def test_every_required_path_fails_closed_when_missing_or_symlinked(self) -> None:
        import shutil

        decoy = self.root / "decoy"
        decoy.mkdir()
        (decoy / "file.txt").write_text("x\n")
        for rel in (*inv.REQUIRED_DIRS, *inv.REQUIRED_FILES):
            with self.subTest(path=rel):
                path = self.root / rel
                backup = self.root / "backup"
                shutil.move(path, backup)
                try:
                    self.assertIn((rel, 1), self.hits("missing-source"))
                    if rel in inv.REQUIRED_DIRS:
                        path.symlink_to(decoy, target_is_directory=True)
                    else:
                        path.symlink_to(decoy / "file.txt")
                    self.assertIn((rel, 1), self.hits("symlink"))
                    path.unlink()
                finally:
                    shutil.move(backup, path)
        self.assertEqual([v for v in self.check() if v.rule in ("missing-source", "symlink")], [])

    def test_tracked_source_under_excluded_directory_is_reported(self) -> None:
        self.write("apps/x/venv/evil.py", "import requests\n")
        self.write("packages/node_modules/m.py", "import os\nos.system('x')\n")
        self.assertEqual(sorted(self.hits("unscanned-source")),
                         [("apps/x/venv/evil.py", 1), ("packages/node_modules/m.py", 1)])

    def test_symlinked_required_root(self) -> None:
        target = self.root / "elsewhere"
        target.mkdir()
        (self.root / "scripts" / "tool.py").unlink()
        (self.root / "scripts").rmdir()
        (self.root / "scripts").symlink_to(target, target_is_directory=True)
        self.assertIn(("scripts", 1), self.hits("symlink"))

    def test_symlinked_directory_and_file_inside_scanned_trees(self) -> None:
        outside = self.root / "outside"
        outside.mkdir()
        (outside / "evil.py").write_text("import requests\n")
        (self.root / "apps" / "linked").symlink_to(outside, target_is_directory=True)
        (self.root / "tests" / "linked.py").symlink_to(outside / "evil.py")
        hits = self.hits("symlink")
        self.assertIn(("apps/linked", 1), hits)
        self.assertIn(("tests/linked.py", 1), hits)
        # Links are never followed: the third-party import behind them is not scanned as if it were local.
        self.assertEqual(self.hits("stdlib-only-runtime"), [])

    def test_symlinked_tracked_path(self) -> None:
        (self.root / "notes").symlink_to(self.root / "apps", target_is_directory=True)
        self.assertIn(("notes", 1), self.hits("symlink"))

    def test_unparsable_python_is_a_violation(self) -> None:
        self.write("packages/broken.py", "def broken(:\n")
        self.assertIn("packages/broken.py", {path for path, _ in self.hits("parse-error")})

    def test_git_failure_fails_closed(self) -> None:
        failed = subprocess.CompletedProcess(["git"], 128, b"", b"fatal")
        with mock.patch.object(inv.subprocess, "run", return_value=failed):
            self.assertIsNone(inv.git_tracked(self.root))
            violations = inv.check(self.root)
        self.assertIn((".", "git"), {(v.path, v.rule) for v in violations})
        with mock.patch.object(inv.subprocess, "run", side_effect=FileNotFoundError("git")):
            self.assertIsNone(inv.git_tracked(self.root))


class StdlibOnlyTests(FixtureCase):  # N01
    def test_third_party_imports_and_dependencies(self) -> None:
        self.write("tests/test_x.py", "import requests\nfrom numpy.linalg import norm\nimport playwright\n")
        self.write("tests/browser_smoke.py", "from playwright.sync_api import sync_playwright\n")
        self.write("apps/ok.py", "from __future__ import annotations\nimport json\nfrom . import sibling\n"
                                 "from packages import x\nimport examples\n")
        self.assertEqual(sorted(self.hits("stdlib-only-runtime")),
                         [("tests/test_x.py", 1), ("tests/test_x.py", 2), ("tests/test_x.py", 3)])

    def test_pyproject_dependencies_must_be_empty(self) -> None:
        self.write("pyproject.toml", '[project]\nname = "x"\ndependencies = ["requests"]\n')
        self.assertEqual(self.hits("stdlib-only-runtime"), [("pyproject.toml", 1)])
        self.write("pyproject.toml", '[project]\nname = "x"\n')
        self.assertEqual(self.hits("stdlib-only-runtime"), [("pyproject.toml", 1)])


class DynamicExecTests(FixtureCase):  # N02
    def test_banned_calls(self) -> None:
        self.write("packages/bad.py", "\n".join([
            "import os, pickle, marshal, subprocess",
            "from os import system as run_it",
            "eval('1')",
            "exec('x = 1')",
            "compile('1', 'f', 'eval')",
            "__import__('json')",
            "os.system('ls')",
            "run_it('ls')",
            "os.popen('ls')",
            "os.execv('/bin/ls', [])",
            "os.spawnl(os.P_WAIT, '/bin/ls')",
            "os.posix_spawn('/bin/ls', [], {})",
            "os.fork()",
            "pickle.loads(b'')",
            "marshal.load(None)",
            "subprocess.run(['ls'], shell=True)",
            "helper(shell=flag)",
        ]) + "\n")
        self.assertEqual([line for _, line in self.hits("no-dynamic-exec")], list(range(3, 18)))

    def test_lookalikes_are_allowed(self) -> None:
        self.write("apps/fine.py", "import re\nfrom re import compile\nre.compile('x')\ncompile('y')\n"
                                   "helper(shell=False)\nos_exit = 1\n")
        self.write("tests/test_free.py", "eval('1')\n")  # tests/ is outside the runtime scope
        self.assertEqual(self.hits("no-dynamic-exec"), [])


class ProcessSpawnTests(FixtureCase):  # N03
    GOOD_RUN = ("import subprocess\nsubprocess.run(['python'], input=b'', close_fds=True, cwd='/', env={}, "
                "timeout=5, check=False)\n")

    def test_imports_outside_launchers(self) -> None:
        self.write("packages/p.py", "import subprocess\nfrom multiprocessing import Pool\nimport pty\n")
        self.write("apps/q.py", "import subprocess as sp\n")
        self.assertEqual(sorted(self.hits("process-spawn")),
                         [("apps/q.py", 1), ("packages/p.py", 1), ("packages/p.py", 2), ("packages/p.py", 3)])

    def test_worker_launcher_isolation_keywords(self) -> None:
        self.write("workers/fixture.py", self.GOOD_RUN)
        self.assertEqual(self.hits("process-spawn"), [])
        for mutation in ("env={}", "cwd='/'", "close_fds=True", "timeout=5"):
            with self.subTest(drop=mutation):
                self.write("workers/fixture.py", self.GOOD_RUN.replace(mutation + ", ", "").replace(mutation, ""))
                self.assertEqual(self.hits("process-spawn"), [("workers/fixture.py", 2)])
        for mutation in ("env={'PATH': '/bin'}", "cwd=here", "close_fds=False", "env=dict(os.environ)"):
            with self.subTest(change=mutation):
                key = mutation.split("=")[0]
                text = re.sub(rf"{key}=[^,]+", mutation, self.GOOD_RUN, count=1)
                self.write("workers/fixture.py", text)
                self.assertEqual(self.hits("process-spawn"), [("workers/fixture.py", 2)])
        self.write("workers/camels_kr.py", "import subprocess\nsubprocess.Popen(['python'])\n"
                                           "subprocess.run(['x'], close_fds=True, cwd='/', env={}, timeout=1, **extra)\n")
        self.assertIn(("workers/camels_kr.py", 2), self.hits("process-spawn"))
        self.assertIn(("workers/camels_kr.py", 3), self.hits("process-spawn"))

    def test_this_script_may_only_list_git_files(self) -> None:
        self.write(inv.SELF_PATH, "import subprocess\nsubprocess.run(['git', 'ls-files', '-z'], cwd='.')\n")
        self.assertEqual(self.hits("process-spawn"), [])
        self.write(inv.SELF_PATH, "import subprocess\nsubprocess.run(['git', 'push'])\nsubprocess.run(argv)\n"
                                  "subprocess.Popen(['git', 'ls-files'])\n")
        self.assertEqual([line for _, line in self.hits("process-spawn")], [2, 3, 4])


class NetworkEgressTests(FixtureCase):  # N04
    def test_unlisted_network_modules(self) -> None:
        self.write("apps/x.py", "\n".join([
            "import socket",
            "from urllib.request import urlopen",
            "from http import client",
            "import http",
            "import asyncio",
            "from xmlrpc.client import ServerProxy",
            "import urllib.parse",
            "from http import HTTPStatus",
            "from urllib.parse import urlsplit",
        ]) + "\n")
        self.assertEqual([line for _, line in self.hits("network-egress")], [1, 2, 3, 4, 5, 6])

    def test_allowlist_is_per_file_and_per_module(self) -> None:
        self.write("packages/providers/local.py", "import socket\nimport http.client\nimport ssl\n")
        self.write("apps/api/server.py", "from http.server import ThreadingHTTPServer\nimport http.client\n")
        self.assertEqual(sorted(self.hits("network-egress")),
                         [("apps/api/server.py", 2), ("packages/providers/local.py", 3)])

    def test_discovery_requests_are_get_only(self) -> None:
        self.write("packages/discovery/arxiv.py", "import http.client\nc.request('GET', '/q')\n"
                                                   "c.request('POST', '/q')\nc.request(method, '/q')\n")
        self.write("packages/discovery/metadata.py", "c.request(method='GET', url='/q')\n")
        self.assertEqual(sorted(self.hits("network-egress")),
                         [("packages/discovery/arxiv.py", 3), ("packages/discovery/arxiv.py", 4),
                          ("packages/discovery/metadata.py", 1)])


class LoopbackBindTests(FixtureCase):  # N05
    def test_bind_address(self) -> None:
        self.write("apps/srv.py", "\n".join([
            "ThreadingHTTPServer(('127.0.0.1', port), Handler)",
            "server.HTTPServer(('localhost', 8080), Handler)",
            "ThreadingHTTPServer(('0.0.0.0', 1), Handler)",
            "HTTPServer(address, Handler)",
            "HOST = '::'",
            "note = 'a::b'",
        ]) + "\n")
        self.assertEqual(sorted(self.hits("loopback-bind")),
                         [("apps/srv.py", 2), ("apps/srv.py", 3), ("apps/srv.py", 3), ("apps/srv.py", 4),
                          ("apps/srv.py", 5)])

    def test_scope_is_apps_and_packages(self) -> None:
        self.write("tests/test_srv.py", "HOST = '0.0.0.0'\n")
        self.write("packages/srv.py", "HOST = '0.0.0.0'\n")
        self.assertEqual(self.hits("loopback-bind"), [("packages/srv.py", 1)])


class PortalBoundaryTests(FixtureCase):  # N06
    def test_python_imports(self) -> None:
        self.write("apps/portal/build.py", "\n".join([
            "from __future__ import annotations",
            "import json",
            "from packages.discovery import candidates",
            "from packages.discovery.catalogue import CRITERIA, Candidate",
            "from packages.research_core.store import DOMAINS",
            "from .translations import text",
            "from packages.research_core.store import Store",
            "from packages.research_core import workflow",
            "from packages.discovery import arxiv",
            "import packages.discovery.metadata",
            "import packages.providers",
            "from packages.discovery.catalogue import synthesis",
            "from ..api import server",
            "import packages.research_core.store",
        ]) + "\n")
        self.assertEqual([line for _, line in self.hits("portal-boundary")], list(range(7, 15)))

    def test_portal_js_is_offline_and_never_writes_raw_html(self) -> None:
        self.write("apps/portal/portal.js", "// fetch( is fine in a comment\nconst a = 1;\n"
                                            "fetch('/x');\nel.innerHTML = s;\nnew WebSocket(u);\n"
                                            "navigator.sendBeacon(u);\nnew XMLHttpRequest();\n"
                                            "eval(s);\nnew Function(s);\n")
        self.assertEqual([line for _, line in self.hits("portal-boundary")], [3, 4, 5, 6, 7, 8, 9])


class PrivateArtifactTests(unittest.TestCase):  # N07
    def test_tracked_private_paths(self) -> None:
        tracked = [".env", "apps/.env.local", ".env.example", "certs/server.pem", "id.key", "lab.sqlite3",
                   "x/lab.sqlite3-wal", "cache.db", "cache.db-journal", "data/raw.csv", "work/notes.txt",
                   ".lab/state", "exports/bundle.json", "uploads/a", "outputs/b", "artifacts/c",
                   "notes/data/ok.md", "apps/keyboard.py", "dbutils.py", "README.md", "packages/data.py"]
        flagged = {v.path for v in inv.check_private_artifacts(tracked)}
        self.assertEqual(flagged, {".env", "apps/.env.local", "certs/server.pem", "id.key", "lab.sqlite3",
                                   "x/lab.sqlite3-wal", "cache.db", "cache.db-journal", "data/raw.csv",
                                   "work/notes.txt", ".lab/state", "exports/bundle.json", "uploads/a",
                                   "outputs/b", "artifacts/c"})


class SecretTests(FixtureCase):  # N08
    def test_credential_patterns_are_reported_redacted(self) -> None:
        secrets = ["sk-" + "a1B2" * 10, "ghp_" + "A" * 36, "github" + "_pat_" + "x1" * 15, "AKIA" + "B" * 16,
                   "AIza" + "c" * 35, "-----BEGIN RSA " + "PRIVATE KEY-----"]
        self.write("apps/config.txt", "\n".join(f"value {s}" for s in secrets) + "\n")
        self.write("tests/fixture.txt", secrets[0] + "\n")  # tests/ is exempt only from the home-path rule
        violations = [v for v in self.check() if v.rule == "secret"]
        self.assertEqual(sorted((v.path, v.line) for v in violations),
                         [("apps/config.txt", n) for n in range(1, 7)] + [("tests/fixture.txt", 1)])
        for violation in violations:
            for secret in secrets:
                self.assertNotIn(secret, str(violation))

    def test_home_directory_paths(self) -> None:
        home = "/" + "home" + "/someone/lab"
        users = "/" + "Users" + "/someone/lab"
        self.write("guide/notes.md", f"Path {home}\nOther {users}\n")
        self.write("tests/test_paths.py", f"P = '{home}'\n")
        self.write("apps/dashboard/static/app.js", f"'{home}'\n")
        self.assertEqual(self.hits("secret"), [("guide/notes.md", 1), ("guide/notes.md", 2)])

    def test_lookalikes_and_binary_files(self) -> None:
        self.write("apps/fine.txt", "task-runner ask-me sk-short /home/ alone\n")
        (self.root / "apps" / "blob.bin").write_bytes(b"\0" + ("sk-" + "z" * 40).encode())
        self.assertEqual(self.hits("secret"), [])


class UiHtmlEgressTests(FixtureCase):  # N15
    def test_raw_html_sinks_and_egress(self) -> None:
        self.write(f"{SRC}/components/Bad.tsx", "\n".join([
            "// fetch( and dangerouslySetInnerHTML in a comment are ignored",
            "/* eval( new Function( */",
            "export const A = () => <div dangerouslySetInnerHTML={{ __html: x }} />;",
            "el.innerHTML = x;",
            "eval(code);",
            "new Function(code);",
            "fetch('/api');",
            "new WebSocket(u);",
            "new EventSource(u);",
            "navigator.sendBeacon(u);",
            "const label = 'safe';",
        ]) + "\n")
        found = sorted((line, rule) for path, line, rule in
                       ((v.path, v.line, v.rule) for v in self.check()) if path.endswith("Bad.tsx"))
        self.assertEqual(found, [(3, "ui-raw-html"), (4, "ui-raw-html"), (5, "ui-raw-html"), (6, "ui-raw-html"),
                                 (7, "ui-egress"), (8, "ui-egress"), (9, "ui-egress"), (10, "ui-egress")])

    def test_api_module_and_tests_are_exempt_from_egress(self) -> None:
        self.write(f"{SRC}/api.ts", "export const a = () => fetch('/api/v1/lab');\n")
        self.write(f"{SRC}/__tests__/api.test.ts", "globalThis.fetch = vi.fn(); fetch('/x');\n")
        self.write(f"{SRC}/test/setup.ts", "el.innerHTML = '';\n")
        self.write(f"{SRC}/components/Refetch.tsx", "const refetch = () => 1; refetch();\n")
        self.assertEqual([str(v) for v in self.check()], [])


class UiRawControlTests(FixtureCase):  # N16
    def test_ratchet(self) -> None:
        a = f"{SRC}/components/A.tsx"
        baseline = {a: 1}
        self.write(a, "export const A = () => <><button>a</button><input /></>;\n")
        self.write(f"{SRC}/components/B.tsx", "export const B = () => <select />;\n")
        self.write(f"{SRC}/design-system/primitives/Button.tsx", "<button /><button />\n")
        self.write(f"{SRC}/pages/DesignSystemShowcasePage.tsx", "<button /><textarea />\n")
        self.write(f"{SRC}/components/C.tsx", "// a real <button> in a comment\nconst x = arr.<input;\n")
        with mock.patch.object(inv, "RAW_CONTROL_BASELINE", baseline):
            self.assertEqual(sorted(self.hits("ui-raw-control")), [(a, 1), (f"{SRC}/components/B.tsx", 1)])
            self.write(a, "export const A = () => <Button />;\n")
            self.write(f"{SRC}/components/B.tsx", "export const B = () => <Select />;\n")
            self.assertEqual(self.hits("ui-raw-control"), [(a, 1)])  # improvement must lower the baseline
            self.write(a, "export const A = () => <button />;\n")
            self.assertEqual(self.hits("ui-raw-control"), [])


class UiDesignSystemBoundaryTests(FixtureCase):  # N17
    def test_deep_primitive_imports(self) -> None:
        self.write(f"{SRC}/components/A.tsx", "import { Button } from '../design-system/primitives/Button';\n"
                                              "import { Card } from '../design-system';\n")
        self.write(f"{SRC}/components/B.tsx", "const m = import('../design-system/primitives/Dialog');\n")
        self.write(f"{SRC}/pages/DesignSystemShowcasePage.tsx",
                   "import { Button } from '../design-system/primitives/Button';\n")
        self.write(f"{SRC}/design-system/index.ts", "export * from './primitives/Button';\n")
        self.write(f"{SRC}/components/__tests__/a.test.tsx", "import { X } from '../../design-system/primitives/x';\n")
        self.assertEqual(sorted(self.hits("ds-boundary")),
                         [(f"{SRC}/components/A.tsx", 1), (f"{SRC}/components/B.tsx", 1),
                          (f"{SRC}/components/__tests__/a.test.tsx", 1)])

    def test_overlays_require_focus_trap(self) -> None:
        self.write(f"{SRC}/components/Modal.tsx", "const x = 1;\nexport const M = () => <div role=\"dialog\" />;\n")
        self.write(f"{SRC}/components/Alert.tsx", "<div role='alertdialog' />\n")
        self.write(f"{SRC}/components/Sheet.tsx", "<div aria-modal=\"true\" />\n")
        self.write(f"{SRC}/components/Trapped.tsx", "useFocusTrap(ref, open);\n<div role=\"dialog\" aria-modal />\n")
        self.write(f"{SRC}/design-system/primitives/Dialog.tsx", "<div role=\"dialog\" />\n")
        self.write(f"{SRC}/components/__tests__/m.test.tsx", "render(<div role=\"dialog\" />)\n")
        self.assertEqual(sorted(self.hits("overlay-trap")),
                         [(f"{SRC}/components/Alert.tsx", 1), (f"{SRC}/components/Modal.tsx", 2),
                          (f"{SRC}/components/Sheet.tsx", 1)])

    def test_korean_typography_in_index_css(self) -> None:
        self.write(f"{SRC}/index.css", "body { color: red }\n")
        self.assertEqual(len(self.hits("typography")), 2)


class AgentDocsTests(FixtureCase):  # N20
    def test_new_documents_and_agent_files_require_allowlist(self) -> None:
        for rel in ("guide/NEW.md", "CLAUDE.md", ".cursorrules", ".cursor/rules/style.mdc", "skills/x/SKILL.md",
                    ".github/copilot-instructions.md", "GEMINI.md", "notes/Plan.MD"):
            self.write(rel, "rules\n")
        self.assertEqual(sorted(path for path, _ in self.hits("doc-allowlist")),
                         sorted([".cursor/rules/style.mdc", ".cursorrules", ".github/copilot-instructions.md",
                                 "CLAUDE.md", "GEMINI.md", "guide/NEW.md", "notes/Plan.MD", "skills/x/SKILL.md"]))

    def test_byte_ceiling_required_docs_and_stale_entries(self) -> None:
        self.write("README.md", "x" * 1001)
        (self.root / "LICENSE").unlink()
        with mock.patch.object(inv, "DOC_BUDGET", {**FIXTURE_BUDGET, "guide/GONE.md": 10}):
            found = {(v.path, v.rule) for v in self.check()}
        self.assertIn(("README.md", "doc-budget"), found)
        self.assertIn(("LICENSE", "doc-allowlist"), found)
        self.assertIn(("guide/GONE.md", "doc-allowlist"), found)

    def test_untracked_required_doc_fails(self) -> None:
        violations = inv.check_agent_docs(self.root, [p for p in self.tracked() if p != "SECURITY.md"],
                                          FIXTURE_BUDGET)
        self.assertIn(("SECURITY.md", "doc-allowlist"), {(v.path, v.rule) for v in violations})


class DocRefTests(FixtureCase):  # N21
    def setUp(self) -> None:
        super().setUp()
        self.missing_test = "tests." + "test_" + "nope"
        self.missing_doc = "docs/" + "MISSING.md"
        self.present_doc = "docs/" + "ARCH.md"
        self.write("guide/B.md", "# Heading One\n\n## 한국어 제목\n\n## Repeat\n\n## Repeat\n\n"
                                 "## Use `code` & more!\n\n<a id=\"custom\"></a>\n")
        self.write("tests/test_real.py", "")
        self.write(self.present_doc, "# Arch\n")
        budget = {**FIXTURE_BUDGET, "guide/A.md": 5000, "guide/B.md": 5000, self.present_doc: 100}
        self.enterContext(mock.patch.object(inv, "DOC_BUDGET", budget))

    def test_links_anchors_and_test_modules(self) -> None:
        self.write("guide/A.md", "\n".join([
            "[ok](B.md) [ok](B.md#heading-one) [ok](./B.md#한국어-제목) [ok](B.md#repeat-1)",
            "[ok](B.md#use-code--more) [ok](B.md#custom) [ok](#local) [ok](../README.md) [ok](https://x.y/z)",
            "# Local",
            "[bad](C.md)",
            "[bad](B.md#nothing)",
            "```",
            "[ignored](nowhere.md)",
            "```",
            "`[ignored](nowhere.md)` and tests.test_real and tests/test_real.py",
            f"Run {self.missing_test} now",
            "[bad](#no-local)",
            "[ref]: missing-ref.md",
            "[escape](../../outside.md)",
        ]) + "\n")
        self.assertEqual(sorted(self.hits("doc-ref")),
                         [("guide/A.md", n) for n in (4, 5, 10, 11, 12, 13)])

    def test_python_doc_references(self) -> None:
        self.write("packages/mod.py", f'"""See {self.present_doc} and {self.missing_doc}."""\n')
        self.assertEqual(self.hits("doc-ref"), [("packages/mod.py", 1)])

    def test_legacy_ratchet_suppresses_and_must_shrink(self) -> None:
        self.write("guide/A.md", "[bad](B.md#nothing)\n")
        legacy = {("guide/A.md", "B.md#nothing")}
        with mock.patch.object(inv, "LEGACY_KNOWN_BROKEN_REFS", legacy):
            self.assertEqual(self.hits("doc-ref"), [])
            self.write("guide/A.md", "[fixed](B.md#heading-one)\n")
            self.assertEqual(self.hits("doc-ref"), [("guide/A.md", 1)])
            self.assertIn("LEGACY_KNOWN_BROKEN_REFS", str(self.check()[0]))

    def test_github_slug(self) -> None:
        self.assertEqual(inv.github_slug("Reserved-gauge evaluation"), "reserved-gauge-evaluation")
        self.assertEqual(inv.github_slug("N12 `api-surface` (write guard)"), "n12-api-surface-write-guard")
        self.assertEqual(inv.github_slug("수문학 Hydrology"), "수문학-hydrology")


# ---------------------------------------------------------------------------------------------------
# Runtime invariants
# ---------------------------------------------------------------------------------------------------


class DomainScopeTests(unittest.TestCase):  # N09
    SCOPE_MESSAGE = "new built-in domain/preset requires recorded human scope review (ADR)"

    def test_domain_scope_is_pinned(self) -> None:
        self.assertEqual(DOMAINS, ("observational_astronomy", "hydrology", "climate_science",
                                   "environmental_monitoring", "energy_data"), self.SCOPE_MESSAGE)
        self.assertEqual(tuple(item["id"] for item in domains.BUILTIN_DOMAINS), DOMAINS, self.SCOPE_MESSAGE)
        self.assertEqual([item["id"] for item in domains.DOMAIN_PRESETS],
                         ["world_models", "materials_science", "computational_neuroscience"], self.SCOPE_MESSAGE)
        schema_path = ROOT / "schemas" / "research-project.schema.json"
        if schema_path.exists():
            schema = json.loads(schema_path.read_text(encoding="utf-8"))
            # Pinned as found: the schema still lists a sixth, pre-existing domain that the runtime registry
            # does not offer. Changing either side requires the same scope review.
            self.assertEqual(schema["properties"]["domain"]["enum"],
                             [*DOMAINS, "civilian_manufacturing_metrology"], self.SCOPE_MESSAGE)


class AppendOnlyTableTests(unittest.TestCase):  # N10
    def test_every_sqlite_table_forbids_update_and_delete(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp) / "lab")
            with ArxivLookup(store, transport=self.fail)._connection(write=True):
                pass
            with MetadataLookup(store)._connection(write=True):
                pass
            databases = {"lab": store.db_path, "arxiv": store.directory / "arxiv-v1.sqlite3",
                         "metadata": store.directory / "crossref-v1.sqlite3"}
            for label, path in databases.items():
                with self.subTest(database=label), contextlib.closing(sqlite3.connect(path)) as conn:
                    tables = [row[0] for row in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
                    self.assertTrue(tables, f"{label} database has no tables")
                    triggers = conn.execute("SELECT tbl_name, sql FROM sqlite_master WHERE type = 'trigger'").fetchall()
                    for table in tables:
                        for action in ("UPDATE", "DELETE"):
                            guarded = [sql for name, sql in triggers if name == table
                                       and re.search(rf"\bBEFORE\s+{action}\s+ON\s+\"?{table}\"?\b", sql, re.I)
                                       and re.search(r"RAISE\s*\(\s*ABORT", sql, re.I)]
                            self.assertTrue(guarded, f"{label}.{table} lacks a BEFORE {action} abort trigger")


def wire_request(store: Store, raw: bytes, token: str) -> tuple[int, dict[str, list[str]], str]:
    wire = WireRequest(raw)
    LabHandler(wire, ("127.0.0.1", 1000), SimpleNamespace(server_port=8765), store=store, csrf_token=token)
    head, body = wire.output.getvalue().decode().split("\r\n\r\n", 1)
    lines = head.split("\r\n")
    headers: dict[str, list[str]] = {}
    for line in lines[1:]:
        key, _, value = line.partition(":")
        headers.setdefault(key.strip().lower(), []).append(value.strip())
    return int(lines[0].split()[1]), headers, body


class ApiCase(unittest.TestCase):
    TOKEN = "invariant-token-0123456789abcdef"

    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.store = Store(Path(temporary.name))

    def request(self, method: str, path: str, *, body: dict | None = None, token: str | None = None):
        extra = "Host: 127.0.0.1:8765\r\nOrigin: http://127.0.0.1:8765"
        payload = b""
        if body is not None:
            payload = json.dumps(body).encode()
            extra += f"\r\nContent-Type: application/json\r\nContent-Length: {len(payload)}"
        if token is not None:
            extra += f"\r\nX-OAL-Token: {token}"
        raw = f"{method} {path} HTTP/1.1\r\n{extra}\r\n\r\n".encode() + payload
        return wire_request(self.store, raw, self.TOKEN)


class SecurityHeaderTests(ApiCase):  # N11
    CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
           "font-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")

    def test_api_security_headers_and_silent_log(self) -> None:
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr):
            for method, path in (("GET", "/api/v1/health"), ("GET", "/api/v1/nowhere?q=private-keyword"),
                                 ("PUT", "/api/v1/health")):
                status, headers, _ = self.request(method, path)
                with self.subTest(method=method, path=path, status=status):
                    self.assertEqual(headers["content-security-policy"], [self.CSP])
                    self.assertEqual(headers["x-content-type-options"], ["nosniff"])
                    self.assertEqual(headers["referrer-policy"], ["no-referrer"])
                    self.assertEqual(headers["cross-origin-resource-policy"], ["same-origin"])
                    self.assertEqual([key for key in headers if key.startswith("access-control-")], [])
            LabHandler.log_message(object(), "%s", "private-keyword")
        self.assertEqual(stderr.getvalue(), "")


GET_ROUTES = [
    "/api/v1/activity", "/api/v1/discovery", "/api/v1/discovery/synthesized",
    "/api/v1/discovery/synthesized/(synth-[0-9a-f]{12})", "/api/v1/domains", "/api/v1/health", "/api/v1/lab",
    "/api/v1/metadata/([a-z][a-z0-9_]{1,47})", "/api/v1/papers", "/api/v1/papers/(arxiv-[0-9a-f]{16})",
    "/api/v1/projects", "/api/v1/projects/([a-zA-Z0-9_-]+)(?:/(records)(?:/([a-zA-Z0-9_-]+))?)?",
    "/api/v1/projects/([a-zA-Z0-9_-]+)/workbench", "/api/v1/reviews", "/api/v1/settings/provider",
    "/api/v1/workspace",
]
POST_ROUTES = [
    "/api/v1/discovery/([a-z0-9-]+)/(triage|accept)", "/api/v1/discovery/synthesize",
    "/api/v1/discovery/synthesized/(synth-[0-9a-f]{12})/(triage|accept)", "/api/v1/domains",
    "/api/v1/evaluation/run", "/api/v1/interchange/import-brief", "/api/v1/metadata/([a-z][a-z0-9_]{1,47})/refresh",
    "/api/v1/papers/search", "/api/v1/projects",
    "/api/v1/projects/([a-zA-Z0-9_-]+)/(submit|decide|revise|analyze|suggest|approve-export|export|public-manifest"
    "|reproductions)",
    "/api/v1/settings/provider",
]


def routes(function: str) -> list[str]:
    """Route literals and ``re.fullmatch`` patterns compared against ``path`` in a LabHandler method."""
    tree = ast.parse((ROOT / "apps" / "api" / "server.py").read_text(encoding="utf-8"))
    method = next(node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef) and node.name == function)
    found = []
    for node in ast.walk(method):
        if (isinstance(node, ast.Compare) and isinstance(node.left, ast.Name) and node.left.id == "path"
                and isinstance(node.ops[0], ast.Eq) and isinstance(node.comparators[0], ast.Constant)):
            found.append(node.comparators[0].value)
        elif (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "fullmatch"
              and node.args and isinstance(node.args[0], ast.Constant)):
            found.append(node.args[0].value)
    return sorted(route for route in found if route.startswith("/api/"))


class ApiSurfaceTests(ApiCase):  # N12
    SAMPLES = {"synth-[0-9a-f]{12}": "synth-0123456789ab", "[a-z0-9-]+": "korean-streamflow",
               "[a-z][a-z0-9_]{1,47}": "hydrology"}

    def expand(self, pattern: str, project_id: str) -> list[str]:
        paths = [pattern]
        for group in re.findall(r"\(([^()]*)\)", pattern):
            if re.fullmatch(r"[a-z-]+(?:\|[a-z-]+)+", group):
                choices = group.split("|")
            else:
                choices = [project_id if group == "[a-zA-Z0-9_-]+" else self.SAMPLES[group]]
            paths = [p.replace(f"({group})", choice, 1) for p in paths for choice in choices]
        for path in paths:
            self.assertRegex(path, f"^{pattern}$")
        return paths

    def snapshot(self) -> tuple[list[str], list[str]]:
        directory = self.store.directory
        files = sorted(p.relative_to(directory).as_posix() for p in directory.rglob("*")
                       if not p.name.endswith(("-wal", "-shm", "-journal")))
        with contextlib.closing(sqlite3.connect(self.store.db_path)) as conn:
            return files, list(conn.iterdump())

    def test_api_routes_snapshot(self) -> None:
        self.assertEqual(routes("route_get"), sorted(GET_ROUTES), "public API changed; update snapshot + ADR")
        self.assertEqual(routes("route_post"), sorted(POST_ROUTES), "public API changed; update snapshot + ADR")

    def test_every_post_route_requires_token(self) -> None:
        project = self.store.create_project(title="Guard", domain="hydrology", question="Guarded?",
                                            actor="operator", request_id="guard")
        expanded = [path for pattern in POST_ROUTES for path in self.expand(pattern, project["id"])]
        self.assertEqual(len(expanded), 21)
        body = {"revision": project["revision"], "actor": "attacker", "request_id": "forged", "title": "x",
                "domain": "hydrology", "question": "x", "decision": "accepted", "reason": "x", "method": "fixture",
                "role": "critic", "content": {}, "report": {}, "rights_checked": True}
        before = self.snapshot()
        for path in expanded:
            for token in (None, "wrong-token"):
                with self.subTest(path=path, token=token):
                    status, _, response = self.request("POST", path, body=body, token=token)
                    self.assertEqual(status, 403, response)
                    self.assertEqual(json.loads(response)["error"]["code"], "forbidden")
        self.assertEqual(self.snapshot(), before)

    def test_non_get_post_methods_return_405(self) -> None:
        for method in ("PUT", "DELETE", "PATCH", "OPTIONS"):
            for path in ("/api/v1/health", "/api/v1/projects"):
                with self.subTest(method=method, path=path):
                    status, headers, _ = self.request(method, path, token=self.TOKEN)
                    self.assertEqual(status, 405)
                    self.assertEqual(headers["allow"], ["GET, HEAD, POST"])


class CliSurfaceTests(unittest.TestCase):  # N13
    COMMANDS = [
        "accept", "approve-export", "arxiv-cache", "arxiv-search", "camels-eval-reserved", "camels-plan",
        "camels-prepare", "camels-prepare-reserved", "camels-run", "candidates", "create", "decide",
        "domain-register", "domains", "eval-harness", "export", "fixture", "fixture-template", "import-brief",
        "init", "list", "metadata", "provider-settings", "public-manifest", "record-reproduction", "revise", "show",
        "stars-eval-reserved", "stars-plan", "stars-prepare", "stars-prepare-reserved", "stars-run", "submit",
        "suggest", "synth-accept", "synth-triage", "synthesize", "synthesized", "triage", "triage-history",
        "verify-export",
    ]

    def test_cli_subcommands_snapshot(self) -> None:
        app = cli_parser()
        subparsers = [a for a in app._actions if isinstance(a, argparse._SubParsersAction)]
        self.assertEqual(len(subparsers), 1)
        self.assertEqual(sorted(subparsers[0].choices), self.COMMANDS, "public CLI changed; update snapshot")
        self.assertEqual(app.parse_args(["camels-plan", "retrieval"]).stage, "retrieval")


class OfflineSuiteTests(unittest.TestCase):  # N14
    def test_offline_network_guard_installed(self) -> None:
        self.assertTrue(tests.offline_guard_installed())
        tests.install_offline_guard()  # idempotent
        self.assertTrue(tests.offline_guard_installed())
        for host in ("example.com", "192.0.2.1", b"example.org", "8.8.8.8"):
            with self.subTest(host=host), self.assertRaisesRegex(OSError, "live network blocked in tests"):
                socket.getaddrinfo(host, 443)
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as outbound:
            outbound.settimeout(0.2)
            with self.assertRaisesRegex(OSError, "live network blocked in tests"):
                outbound.connect(("192.0.2.1", 9))
            with self.assertRaisesRegex(OSError, "live network blocked in tests"):
                outbound.connect_ex(("192.0.2.1", 9))
        with self.assertRaisesRegex(OSError, "live network blocked in tests"):
            socket.create_connection(("example.com", 80), timeout=0.2)

    def test_loopback_and_unix_sockets_still_work(self) -> None:
        self.assertTrue(socket.getaddrinfo("localhost", 80))
        with socket.create_server(("127.0.0.1", 0)) as server:
            port = server.getsockname()[1]
            with socket.create_connection(("127.0.0.1", port), timeout=2):
                pass
            with socket.create_connection(("localhost", port), timeout=2):
                pass
        if hasattr(socket, "AF_UNIX"):
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, "s")
                with socket.socket(socket.AF_UNIX) as listener:
                    listener.bind(path)
                    listener.listen(1)
                    with socket.socket(socket.AF_UNIX) as client:
                        client.connect(path)

    def test_makefile_discovers_from_the_top_level(self) -> None:
        makefile = (ROOT / "Makefile").read_text(encoding="utf-8")
        self.assertIn("-m unittest discover -s tests -t . -v", makefile)


class CiGateTests(unittest.TestCase):  # N18
    def test_ci_workflow_runs_required_gates(self) -> None:
        workflow = (ROOT / ".github" / "workflows" / "verify.yml").read_text(encoding="utf-8")
        for gate in ("make check", "scripts/build_tokens.py --check", "scripts/check_design_tokens.py",
                     "run typecheck", "web test", "tests.browser_smoke", "permissions:"):
            with self.subTest(gate=gate):
                self.assertIn(gate, workflow)
        self.assertRegex(workflow, r"(?m)^permissions:\s*\n\s+contents:\s*read\s*$")
        self.assertNotRegex(workflow, r":\s*write\b")


if __name__ == "__main__":
    unittest.main()
