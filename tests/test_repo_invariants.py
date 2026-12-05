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
import hashlib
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
    "examples/__init__.py": "",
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
        counts = inv.raw_control_counts(ROOT, files)
        self.assertEqual(counts, inv.RAW_CONTROL_BASELINE)
        self.assertEqual(sum(counts.values()), inv.RAW_CONTROL_MAX_TOTAL)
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
        self.enterContext(mock.patch.object(inv, "RAW_CONTROL_MAX_TOTAL", 0))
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
        self.write(inv.SELF_PATH, "import subprocess\nsubprocess.run(['git', 'ls-files', '-z'], capture_output=True)\n")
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
        self.write("packages/discovery/metadata.py", "import http.client\nc = http.client.HTTPSConnection(h)\n"
                                                      "c.request(method='GET', url='/q')\nc.request(method='PUT')\n")
        self.assertEqual(sorted(self.hits("network-egress")),
                         [("packages/discovery/arxiv.py", 3), ("packages/discovery/arxiv.py", 4),
                          ("packages/discovery/metadata.py", 4)])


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
        with mock.patch.object(inv, "RAW_CONTROL_BASELINE", baseline), \
                mock.patch.object(inv, "RAW_CONTROL_MAX_TOTAL", 1):
            self.assertEqual(sorted(self.hits("ui-raw-control")),
                             [(SRC, 1), (a, 1), (f"{SRC}/components/B.tsx", 1)])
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

    def test_empty_legacy_ratchet_is_a_valid_end_state(self) -> None:
        self.write("guide/A.md", "[ok](B.md#heading-one)\n")
        for empty in ({}, set(), frozenset()):
            with self.subTest(empty=type(empty).__name__):
                self.assertEqual(inv.check_doc_refs(self.root, self.tracked(), empty), [])
        self.assertIsInstance(inv.check_doc_refs(ROOT, inv.git_tracked(ROOT) or [], {}), list)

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


class RedTeamStaticRegressionTests(FixtureCase):
    """Regression tests for the adversarial review of the first enforcement commit."""

    # N02 / N03 -------------------------------------------------------------------------------------
    def test_getattr_and_local_aliases_of_banned_callables(self) -> None:
        self.write("packages/sneaky.py", "\n".join([
            "import os, builtins, pickle, marshal, subprocess",
            "getattr(os, 'system')('ls')",
            "getattr(builtins, 'eval')('1')",
            "s = os.system",
            "s('ls')",
            "loader = pickle.loads",
            "e = eval",
            "m = marshal",
            "m.loads(b'')",
            "getattr(os, name)",
            "vars(os)",
            "os.__dict__['system']",
            "__builtins__['exec']",
            "fn = getattr(os, 'execv')",
        ]) + "\n")
        # Line 8 only aliases the module; its banned use is reported on line 9.
        self.assertEqual(sorted({line for _, line in self.hits("no-dynamic-exec")}), [2, 3, 4, 5, 6, 7, *range(9, 15)])

    def test_aliased_subprocess_in_launcher_and_bounded_timeout(self) -> None:
        good = "subprocess.run(['p'], close_fds=True, cwd='/', env={}, timeout=5)"
        self.write("workers/fixture.py", "import subprocess\nfn = subprocess.run\n" + good.replace("subprocess.run", "fn")
                   .replace("cwd='/', ", "") + "\n")
        self.assertEqual(self.hits("process-spawn"), [("workers/fixture.py", 3)])
        self.write("workers/fixture.py", "import subprocess\n" + good + "\n")
        for timeout, ok in (("timeout=None", False), ("timeout=0", False), ("timeout=-1", False),
                            ("timeout=True", False), ("timeout=LIMIT", True), ("timeout=UNKNOWN", False),
                            ("timeout=BAD", False), ("timeout=compute()", False), ("timeout=2.5", True)):
            with self.subTest(timeout=timeout):
                self.write("workers/variable_stars.py", "import subprocess\nLIMIT = 10\nBAD = None\n"
                           + good.replace("timeout=5", timeout) + "\n")
                self.assertEqual(self.hits("process-spawn"), [] if ok else [("workers/variable_stars.py", 4)])

    def test_self_exception_allows_only_safe_keywords_and_git_options(self) -> None:
        cases = {
            "['git', '-c', 'core.fsmonitor=false', '-C', str(root), 'ls-files', '-z'], capture_output=True, "
            "check=False, timeout=60": True,
            "['git', 'ls-files'], text=True, encoding='utf-8', errors='replace'": True,
            "['git', 'ls-files'], cwd=root": False,
            "['git', 'ls-files'], env={}": False,
            "['git', 'ls-files'], executable='/bin/sh'": False,
            "['git', 'ls-files'], shell=False": False,
            "['git', 'ls-files'], **options": False,
            "['git', '-c', 'core.fsmonitor=/tmp/evil', 'ls-files']": False,
            "['git', '-c', 'alias.x=!sh', 'ls-files']": False,
            "['git', 'ls-files', pathspec]": False,
            "['git', 'ls-files', '--', 'x']": False,
            "['git', 'ls-files'], ['extra']": False,
            "['git', '-C', root, 'ls-files']": False,
            "['git', '-C', str(root / 'other'), 'ls-files']": False,
            "['git', '-C', '/etc', 'ls-files']": False,
            "['git', '-C', str(root), '-C', str(root), 'ls-files', '--cached']": True,
        }
        for arguments, ok in cases.items():
            with self.subTest(arguments=arguments):
                self.write(inv.SELF_PATH, f"import subprocess\nrun = subprocess.run\nrun({arguments})\n")
                self.assertEqual(self.hits("process-spawn"), [] if ok else [(inv.SELF_PATH, 3)])

    def test_timeout_constant_rebinding_anywhere_invalidates_it(self) -> None:
        call = "subprocess.run(['p'], close_fds=True, cwd='/', env={}, timeout=LIMIT)\n"
        cases = {
            "LIMIT: int = 10\n": True,
            "LIMIT: int\nLIMIT = 10\n": True,
            "LIMIT = 10\nLIMIT = 20\n": True,
            "LIMIT: int | None = None\n": False,
            "LIMIT = 10\nLIMIT = None\n": False,
            "LIMIT = 10\nif flag:\n    LIMIT = 0\n": False,
            "LIMIT = 10\ndef tune():\n    global LIMIT\n    LIMIT = compute()\n": False,
            "LIMIT = 10\nLIMIT += 5\n": False,
            "LIMIT = 10\ndel LIMIT\n": False,
            "LIMIT = 10\nfor LIMIT in range(3):\n    pass\n": False,
            "LIMIT = 10\ndef f(LIMIT):\n    pass\n": False,
            "LIMIT = 10\nLIMIT, other = None, 1\n": False,
            "LIMIT = 10\nwith opener() as LIMIT:\n    pass\n": False,
        }
        for prelude, ok in cases.items():
            with self.subTest(prelude=prelude):
                text = "import subprocess\n" + prelude + call
                self.write("workers/camels_kr.py", text)
                line = text.count("\n")
                self.assertEqual(self.hits("process-spawn"), [] if ok else [("workers/camels_kr.py", line)])

    def test_multi_level_server_subclasses_and_aliases(self) -> None:
        self.write("apps/srv.py", "\n".join([
            "from http.server import HTTPServer",
            "class A(HTTPServer):",
            "    pass",
            "class B(A):",
            "    pass",
            "class C(B):",
            "    pass",
            "Alias = C",
            "B(('127.0.0.1', 1), H)",
            "C(('10.0.0.1', 1), H)",
            "Alias(('localhost', 1), H)",
            "class Unrelated:",
            "    pass",
            "Unrelated(('10.0.0.1', 1))",
        ]) + "\n")
        self.assertEqual(sorted(line for _, line in self.hits("loopback-bind")), [10, 11])

    def test_regex_after_control_condition(self) -> None:
        strip = inv.strip_js_comments
        for source in ("if (x) /[//]/; new XMLHttpRequest()", "while (ok(a)) /\\/\\//.test(s); fetch(u)",
                       "for (const k of ks) /a//* note */; fetch(u)", "with (o) /x\\/\\//; fetch(u)"):
            with self.subTest(source=source):
                kept = strip(source + "\n")
                self.assertTrue("XMLHttpRequest" in kept or "fetch(u)" in kept, kept)
        self.assertNotIn("fetch", strip("total = f(a) / 2 // fetch(u)\n"))  # ")" of a call: division
        self.write("apps/portal/extra.js", "if (x) /[//]/; new XMLHttpRequest();\n")
        self.write(f"{SRC}/components/Cond.tsx", "if (ready) /[//]/.test(s); new XMLHttpRequest();\n")
        self.assertEqual(self.hits("portal-boundary"), [("apps/portal/extra.js", 1)])
        self.assertEqual(self.hits("ui-egress"), [(f"{SRC}/components/Cond.tsx", 1)])

    def test_raw_control_after_punctuation(self) -> None:
        self.write(f"{SRC}/components/P.tsx", "<p>Save.<button>a</button> Or,<input/> (<select>)</select>"
                                              "<buttons /></p>\n")
        self.assertEqual(inv.raw_control_counts(self.root, self.tracked()), {f"{SRC}/components/P.tsx": 3})

    def test_focus_trap_must_be_a_call_not_a_regex_or_declaration(self) -> None:
        decoys = {
            "Regex.tsx": "const r = /useFocusTrap(x)/;\n",
            "Decl.tsx": "function useFocusTrap(ref) { return ref }\n",
            "Declare.tsx": "declare function useFocusTrap(ref: unknown): void;\n",
            "Gen.tsx": "export function* useFocusTrap(ref) {}\n",
        }
        for name, text in decoys.items():
            self.write(f"{SRC}/components/{name}", text + "<div role=\"dialog\" />\n")
        self.write(f"{SRC}/components/Real.tsx", "function useFocusTrap(r) {}\nuseFocusTrap(ref);\n"
                                                 "<div role=\"dialog\" />\n")
        self.assertEqual(sorted(path for path, _ in self.hits("overlay-trap")),
                         sorted(f"{SRC}/components/{name}" for name in decoys))

    # N04 / N05 -------------------------------------------------------------------------------------
    def test_get_only_putrequest_keyword_and_unrelated_request_methods(self) -> None:
        self.write("packages/discovery/arxiv.py", "\n".join([
            "import http.client",
            "from contextlib import closing",
            "with closing(http.client.HTTPSConnection(HOST)) as conn:",
            "    conn.request('GET', path)",
            "    conn.request(method='GET', url=path)",
            "    conn.request(verb, path)",
            "    conn.putrequest('GET', path)",
            "    conn.putrequest('POST', path)",
            "    conn.request(method='DELETE', url=path)",
            "    conn.request('GET', path, **extra)",
            "session.request(query)",
            "registry.request('lookup')",
            "other.request('post', path)",
            "conn2 = open_conn()",
            "conn2.request(verb, path)",
            "helper.request(url=path)",
            "conn2.request('GET', path)",
        ]) + "\n")
        self.assertEqual(sorted(line for _, line in self.hits("network-egress")), [6, 8, 9, 10, 13, 15, 16])

    def test_loopback_bind_aliases_keywords_and_subclasses(self) -> None:
        self.write("apps/srv.py", "\n".join([
            "from http.server import ThreadingHTTPServer as TS",
            "Server = TS",
            "Server(('127.0.0.1', port), H)",
            "Server(('localhost', port), H)",
            "TS(server_address=('127.0.0.1', port), RequestHandlerClass=H)",
            "TS(server_address=address, RequestHandlerClass=H)",
            "TS(RequestHandlerClass=H)",
            "class Mine(TS):",
            "    pass",
            "Mine(('10.0.0.1', 1), H)",
        ]) + "\n")
        self.assertEqual(sorted(line for _, line in self.hits("loopback-bind")), [4, 6, 7, 10])

    # N06 -------------------------------------------------------------------------------------------
    def test_portal_scans_nested_modules_and_scripts(self) -> None:
        self.write("apps/portal/sub/__init__.py", "")
        self.write("apps/portal/sub/helpers.py", "from packages.research_core.store import Store\n"
                                                 "from ..build import build\nfrom ...api import server\n")
        self.write("apps/portal/assets/extra.js", "\n".join([
            "fetch /* split */ (url);",
            "window['fetch'](url);",
            "globalThis[\"eval\"](code);",
            "self['XMLHttpRequest'];",
            "el['innerHTML'] = html;",
            "el.outerHTML = html;",
            "import('./mod.js');",
            "const ok = 'fine';",
        ]) + "\n")
        found = sorted(set(self.hits("portal-boundary")))
        self.assertEqual(found, [("apps/portal/assets/extra.js", n) for n in range(1, 8)]
                         + [("apps/portal/sub/helpers.py", 1), ("apps/portal/sub/helpers.py", 3)])

    # N07 / N08 -------------------------------------------------------------------------------------
    def test_private_lab_directory_at_any_depth(self) -> None:
        flagged = {v.path for v in inv.check_private_artifacts(["apps/.lab/state.json", "x/y/.lab/z", "a/lab/b"])}
        self.assertEqual(flagged, {"apps/.lab/state.json", "x/y/.lab/z"})

    def test_large_and_non_utf8_text_files_are_still_scanned(self) -> None:
        secret = "ghp_" + "Q" * 36
        big = self.root / "apps" / "big.txt"
        with big.open("w", encoding="utf-8") as stream:
            for _ in range(70_000):
                stream.write("x" * 63 + "\n")
            stream.write(f"tail {secret}\n")
        self.assertGreater(big.stat().st_size, 4 * 1024 * 1024)
        (self.root / "apps" / "latin1.txt").write_bytes(b"caf\xe9 " + secret.encode() + b"\n")
        self.assertEqual(sorted(self.hits("secret")), [("apps/big.txt", 70_001), ("apps/latin1.txt", 1)])

    def test_examples_are_in_python_scope(self) -> None:
        self.write("examples/loader.py", "import yaml\n")
        self.assertEqual(self.hits("stdlib-only-runtime"), [("examples/loader.py", 1)])

    # N15–N17 ---------------------------------------------------------------------------------------
    def test_comment_stripper_keeps_regexes_and_urls(self) -> None:
        strip = inv.strip_js_comments
        self.assertIn("fetch(u)", strip("const r = /[/]/; fetch(u)\n"))
        self.assertIn("fetch(u)", strip("const r = /https?:\\/\\//i; fetch(u)\n"))
        self.assertIn("fetch(u)", strip("<a>See https://example.org</a>; fetch(u)\n"))
        self.assertIn("fetch(u)", strip("x = a / b / c; fetch(u)\n"))
        self.assertNotIn("fetch", strip("x = 1 // fetch(u)\n/* fetch(u) */\n"))
        self.assertEqual(strip("a\n// b\nc /* d\ne */ f\n").count("\n"), 4)

    def test_ui_xhr_bracket_access_regex_and_url_text(self) -> None:
        self.write(f"{SRC}/components/Sneaky.tsx", "\n".join([
            "const r = /[/]/; fetch(u);",
            "<a>https://example.org</a>; new XMLHttpRequest();",
            "window['fetch'](u);",
            "el['innerHTML'] = h;",
            "props[\"dangerouslySetInnerHTML\"] = h;",
            "globalThis[`eval`](s);",
            "const safe = items['label'];",
        ]) + "\n")
        found = sorted({(v.line, v.rule) for v in self.check() if v.path.endswith("Sneaky.tsx")})
        self.assertEqual(found, [(1, "ui-egress"), (2, "ui-egress"), (3, "ui-egress"), (4, "ui-raw-html"),
                                 (5, "ui-raw-html"), (6, "ui-raw-html")])

    def test_raw_controls_after_text_and_total_ceiling(self) -> None:
        self.write(f"{SRC}/components/T.tsx", "export const T = () => <p>Save<button>x</button>"
                                              "<inputs /><input/></p>;\n")
        self.assertEqual(inv.raw_control_counts(self.root, self.tracked()), {f"{SRC}/components/T.tsx": 2})
        found = inv.check_ui_raw_controls(self.root, self.tracked(), {f"{SRC}/components/T.tsx": 2}, 1)
        self.assertEqual([v.path for v in found], [SRC])
        self.assertIn("RAW_CONTROL_MAX_TOTAL", found[0].message)
        stale = inv.check_ui_raw_controls(self.root, self.tracked(), {f"{SRC}/components/T.tsx": 2}, 5)
        self.assertEqual([v.path for v in stale], [SRC])
        self.assertIn("lower the ceiling", stale[0].message)

    def test_template_literal_imports_and_string_only_focus_trap(self) -> None:
        self.write(f"{SRC}/components/Lazy.tsx", "const m = import(`../design-system/primitives/${name}`);\n"
                                                 "const n = require('../design-system/primitives/x');\n")
        self.write(f"{SRC}/components/Fake.tsx", "const hint = 'useFocusTrap(ref)';\n// useFocusTrap(ref)\n"
                                                 "<div role=\"dialog\" />\n")
        self.assertEqual(sorted(self.hits("ds-boundary")), [(f"{SRC}/components/Lazy.tsx", 1),
                                                            (f"{SRC}/components/Lazy.tsx", 2)])
        self.assertEqual(self.hits("overlay-trap"), [(f"{SRC}/components/Fake.tsx", 3)])

    # N21 -------------------------------------------------------------------------------------------
    def test_multiline_links_and_untracked_targets(self) -> None:
        self.enterContext(mock.patch.object(inv, "DOC_BUDGET", {**FIXTURE_BUDGET, "guide/A.md": 999,
                                                                "guide/B.md": 999}))
        self.write("guide/B.md", "# Present\n")
        self.write("guide/A.md", "See [a wrapped\nlink](B.md#present) and [another\nbroken one](C.md).\n\n"
                                 "[local only](scratch.md)\n")
        self.write("guide/scratch.md", "untracked\n")
        tracked = [p for p in self.tracked() if p != "guide/scratch.md"]
        violations = inv.check_doc_refs(self.root, tracked, set())
        self.assertEqual(sorted((v.line, v.message) for v in violations),
                         [(2, "C.md -> link target does not exist"),
                          (5, "scratch.md -> link target is not tracked by git")])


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
        self.assertTrue(schema_path.is_file(), "the research-project schema must exist")
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        # Pinned as found: the schema still lists a sixth, pre-existing domain that the runtime registry
        # does not offer. Changing either side requires the same scope review.
        self.assertEqual(schema["properties"]["domain"]["enum"],
                         [*DOMAINS, "civilian_manufacturing_metrology"], self.SCOPE_MESSAGE)


def _seed_value(declared: str) -> object:
    declared = declared.upper()
    if "INT" in declared:
        return 1
    if any(word in declared for word in ("REAL", "FLOA", "DOUB")):
        return 1.0
    if "BLOB" in declared:
        return b"x"
    return "{}"


def append_only_problems(conn: sqlite3.Connection) -> list[str]:
    """Seed one row in every application table, then prove UPDATE and DELETE are refused and the row survives.

    Tables are enumerated dynamically; ``sqlite\\_%`` is escaped so only SQLite's internal tables are skipped.
    CHECK and foreign-key constraints are disabled for seeding only; the append-only triggers stay active.
    """
    problems = []
    conn.execute("PRAGMA foreign_keys = OFF")
    conn.execute("PRAGMA ignore_check_constraints = ON")
    tables = [row[0] for row in conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name")]
    if not tables:
        return ["no application tables"]
    for table in tables:
        quoted = '"' + table.replace('"', '""') + '"'
        columns = [row for row in conn.execute(f"PRAGMA table_xinfo({quoted})") if row[6] == 0]
        names = ", ".join('"' + c[1].replace('"', '""') + '"' for c in columns)
        try:
            conn.execute(f"INSERT INTO {quoted} ({names}) VALUES ({', '.join('?' * len(columns))})",
                         [_seed_value(c[2] or "") for c in columns])
            conn.commit()
        except sqlite3.DatabaseError as exc:
            problems.append(f"{table}: could not seed a row ({exc})")
            continue
        statements = []
        for column in columns:  # every column, each to a value that differs from the stored one
            col = '"' + column[1].replace('"', '""') + '"'
            changed = (f"CASE typeof({col}) WHEN 'integer' THEN {col} + 1 WHEN 'real' THEN {col} + 1.0 "
                       f"WHEN 'blob' THEN zeroblob(length({col}) + 1) "
                       f"ELSE COALESCE(CAST({col} AS TEXT), '') || '_x' END")
            statements.append(("UPDATE " + column[1], f"UPDATE {quoted} SET {col} = {changed}"))
        for action, statement in (*statements, ("DELETE", f"DELETE FROM {quoted}")):
            try:
                conn.execute(statement)
                conn.commit()
            except sqlite3.DatabaseError:
                conn.rollback()
            else:
                problems.append(f"{table}: {action} was allowed")
        if conn.execute(f"SELECT count(*) FROM {quoted}").fetchone()[0] != 1:
            problems.append(f"{table}: seeded row did not survive")
    return problems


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
                    self.assertEqual(append_only_problems(conn), [])

    def test_probe_catches_inert_triggers_and_sqlite_prefixed_names(self) -> None:
        with contextlib.closing(sqlite3.connect(":memory:")) as conn:
            conn.executescript("""
                CREATE TABLE guarded (id INTEGER PRIMARY KEY, body TEXT NOT NULL CHECK (json_valid(body) AND 0));
                CREATE TRIGGER g_u BEFORE UPDATE ON guarded BEGIN SELECT RAISE(ABORT, 'immutable'); END;
                CREATE TRIGGER g_d BEFORE DELETE ON guarded BEGIN SELECT RAISE(ABORT, 'immutable'); END;
                CREATE TABLE inert (id INTEGER PRIMARY KEY);
                CREATE TRIGGER i_u BEFORE UPDATE ON inert WHEN 0 BEGIN SELECT RAISE(ABORT, 'never'); END;
                CREATE TRIGGER i_d BEFORE DELETE ON inert WHEN 0 BEGIN SELECT RAISE(ABORT, 'never'); END;
                CREATE TABLE sqlitex_probe (value TEXT);
                CREATE TABLE noop (id INTEGER PRIMARY KEY, body TEXT, data BLOB, score REAL);
                CREATE TRIGGER n_u BEFORE UPDATE ON noop
                    WHEN NEW.id IS OLD.id AND NEW.body IS OLD.body AND NEW.data IS OLD.data
                         AND NEW.score IS OLD.score
                    BEGIN SELECT RAISE(ABORT, 'only no-op updates are refused'); END;
                CREATE TRIGGER n_d BEFORE DELETE ON noop BEGIN SELECT RAISE(ABORT, 'immutable'); END;
                CREATE TABLE partial (id INTEGER PRIMARY KEY, body TEXT);
                CREATE TRIGGER p_u BEFORE UPDATE OF id ON partial BEGIN SELECT RAISE(ABORT, 'immutable'); END;
                CREATE TRIGGER p_d BEFORE DELETE ON partial BEGIN SELECT RAISE(ABORT, 'immutable'); END;
            """)
            problems = append_only_problems(conn)
        self.assertEqual(problems, ["inert: UPDATE id was allowed", "inert: DELETE was allowed",
                                    "inert: seeded row did not survive", "noop: UPDATE id was allowed",
                                    "noop: UPDATE body was allowed", "noop: UPDATE data was allowed",
                                    "noop: UPDATE score was allowed", "partial: UPDATE body was allowed",
                                    "sqlitex_probe: UPDATE value was allowed", "sqlitex_probe: DELETE was allowed",
                                    "sqlitex_probe: seeded row did not survive"])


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


# Every other use of `path`/`self.path` in the dispatchers. A new dispatch form (`path in (...)`,
# `path.startswith(...)`, a fullmatch outside /api/) changes this list and fails the snapshot.
OTHER_PATH_USES = {
    "route_get": [
        "len(self.path)", "path != '/'", "path = parsed.path",
        "path in ('/', '/discover', '/projects', '/inputs', '/runs', '/reviews', '/activity', '/settings')",
        "path.startswith('/api/')",
        "re.fullmatch('/projects/[a-zA-Z0-9_-]+(?:/(?:evidence|records|manuscript|records/[a-zA-Z0-9_-]+))?', path)",
        "self._serve_static(path)", "self.path.startswith('/')", "self.path.startswith('//')", "urlsplit(self.path)",
    ],
    "route_post": ["len(self.path)", "path = urlsplit(self.path).path", "self.path.startswith('/api/v1/')",
                   "urlsplit(self.path)"],
}


def route_uses(function: str, source: str | None = None) -> tuple[list[str], list[str]]:
    """``(routes, other_uses)`` for a LabHandler dispatcher: routes are ``<path> == "/api/..."`` literals and
    ``re.fullmatch("/api/...", <path>)`` patterns, where ``<path>`` is the local ``path`` or any ``.path``
    attribute; every other use is returned verbatim."""
    source = source if source is not None else (ROOT / "apps" / "api" / "server.py").read_text(encoding="utf-8")
    tree = ast.parse(source)
    method = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == function)
    parents = {child: node for node in ast.walk(method) for child in ast.iter_child_nodes(node)}
    routes, other = [], []
    for node in ast.walk(method):
        # `path`, `self.path`, `parsed.path`, `urlsplit(...).path`: any route-bearing expression.
        is_path = (isinstance(node, ast.Name) and node.id == "path" and isinstance(node.ctx, ast.Load)) or (
            isinstance(node, ast.Attribute) and node.attr == "path" and isinstance(node.ctx, ast.Load))
        if not is_path:
            continue
        parent = parents[node]
        if (isinstance(parent, ast.Compare) and parent.left is node and len(parent.ops) == 1
                and isinstance(parent.ops[0], ast.Eq) and isinstance(parent.comparators[0], ast.Constant)
                and str(parent.comparators[0].value).startswith("/api/")):
            routes.append(parent.comparators[0].value)
        elif (isinstance(parent, ast.Call) and isinstance(parent.func, ast.Attribute)
              and parent.func.attr == "fullmatch" and len(parent.args) == 2 and parent.args[1] is node
              and isinstance(parent.args[0], ast.Constant) and str(parent.args[0].value).startswith("/api/")):
            routes.append(parent.args[0].value)
        else:
            if isinstance(parent, ast.Attribute) and isinstance(parents.get(parent), ast.Call) \
                    and parents[parent].func is parent:
                parent = parents[parent]
            other.append(ast.unparse(parent))
    return sorted(routes), sorted(other)


def routes(function: str) -> list[str]:
    return route_uses(function)[0]


def expected_post_count() -> int:
    """Concrete POST paths implied by POST_ROUTES: each `(a|b|c)` action group multiplies the count."""
    total = 0
    for pattern in POST_ROUTES:
        count = 1
        for group in re.findall(r"\(([^()]*)\)", pattern):
            if re.fullmatch(r"[a-z-]+(?:\|[a-z-]+)+", group):
                count *= len(group.split("|"))
        total += count
    return total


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

    def snapshot(self) -> dict[str, str]:
        """SHA-256 of every file under the lab directory: the journal, its WAL, artifacts and both caches."""
        directory = self.store.directory
        return {p.relative_to(directory).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                for p in sorted(directory.rglob("*")) if p.is_file()}

    def test_api_routes_snapshot(self) -> None:
        for function, pinned in (("route_get", GET_ROUTES), ("route_post", POST_ROUTES)):
            found, other = route_uses(function)
            self.assertEqual(found, sorted(pinned), f"{function}: public API changed; update snapshot + ADR")
            self.assertEqual(other, sorted(OTHER_PATH_USES[function]),
                             f"{function}: unrecognised path dispatch; extract it as a route or pin it")

    def test_route_extractor_flags_unrecognised_dispatch(self) -> None:
        source = ("class H:\n    def route_post(self):\n        parsed = urlsplit(self.path)\n"
                  "        path = parsed.path\n"
                  "        if path == '/api/v1/projects':\n            pass\n"
                  "        if parsed.path == '/api/v1/hidden':\n            pass\n"
                  "        if path in ('/api/v1/sneaky', '/api/v1/other'):\n            pass\n")
        found, other = route_uses("route_post", source)
        self.assertEqual(found, ["/api/v1/hidden", "/api/v1/projects"])
        self.assertIn("path in ('/api/v1/sneaky', '/api/v1/other')", other)

    def test_every_post_route_requires_token(self) -> None:
        project = self.store.create_project(title="Guard", domain="hydrology", question="Guarded?",
                                            actor="operator", request_id="guard")
        with ArxivLookup(self.store, transport=self.fail)._connection(write=True):
            pass
        with MetadataLookup(self.store)._connection(write=True):
            pass
        artifacts = self.store.directory / "exports"
        artifacts.mkdir(exist_ok=True)
        (artifacts / "bundle.json").write_text('{"kept": true}\n')
        expanded = [path for pattern in POST_ROUTES for path in self.expand(pattern, project["id"])]
        self.assertEqual(len(expanded), expected_post_count(),
                         "every pinned POST pattern and action alternative must expand to one concrete path")
        self.assertEqual(len(set(expanded)), len(expanded))
        body = {"revision": project["revision"], "actor": "attacker", "request_id": "forged", "title": "x",
                "domain": "hydrology", "question": "x", "decision": "accepted", "reason": "x", "method": "fixture",
                "role": "critic", "content": {}, "report": {}, "rights_checked": True}
        before = self.snapshot()
        self.assertTrue({"arxiv-v1.sqlite3", "crossref-v1.sqlite3", "exports/bundle.json"} <= set(before), before)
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

    def test_datagram_and_reverse_lookups_are_guarded(self) -> None:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
            for args in ((b"x", ("192.0.2.1", 53)), (b"x", 0, ("192.0.2.1", 53))):
                with self.subTest(args=args), self.assertRaisesRegex(OSError, "live network blocked in tests"):
                    udp.sendto(*args)
            if hasattr(udp, "sendmsg"):
                with self.assertRaisesRegex(OSError, "live network blocked in tests"):
                    udp.sendmsg([b"x"], [], 0, ("192.0.2.1", 53))
        for call in (lambda: socket.gethostbyaddr("8.8.8.8"), lambda: socket.gethostbyaddr("example.com"),
                     lambda: socket.getnameinfo(("8.8.8.8", 53), 0)):
            with self.assertRaisesRegex(OSError, "live network blocked in tests"):
                call()
        numeric = socket.NI_NUMERICHOST | socket.NI_NUMERICSERV
        self.assertEqual(socket.getnameinfo(("127.0.0.1", 80), numeric), ("127.0.0.1", "80"))
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as server, \
                socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            server.bind(("127.0.0.1", 0))
            server.settimeout(2)
            client.sendto(b"ping", server.getsockname())
            if hasattr(client, "sendmsg"):
                client.sendmsg([b"pong"], [], 0, server.getsockname())
            self.assertEqual(server.recvfrom(16)[0], b"ping")
        if hasattr(socket, "AF_UNIX"):
            with tempfile.TemporaryDirectory() as tmp, socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as receiver, \
                    socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sender:
                path = os.path.join(tmp, "dgram")
                receiver.bind(path)
                receiver.settimeout(2)
                sender.sendto(b"u", path)
                self.assertEqual(receiver.recv(4), b"u")

    def test_makefile_discovers_from_the_top_level(self) -> None:
        makefile = (ROOT / "Makefile").read_text(encoding="utf-8")
        self.assertIn("-m unittest discover -s tests -t . -v", makefile)


def workflow_commands(text: str) -> list[str]:
    """Executable shell lines of every ``run:`` step in a GitHub Actions workflow.

    Handles ``run: cmd``, quoted scalars (``run: "make check"``/``'make check'``) and block scalars
    (``run: |``/``run: >``). Drops YAML and shell comments, blank lines, ``echo``/``printf`` lines and the
    bodies of shell here-documents (``<<EOF`` … ``EOF``), so a gate that is only mentioned does not count.
    """
    commands: list[str] = []
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        match = re.match(r"^(\s*)(?:-\s+)?run:\s*(.*)$", lines[i])
        i += 1
        if not match:
            continue
        indent, value = len(match.group(1)), match.group(2).strip()
        if value[:1] in ("|", ">"):
            block: list[str] = []
            while i < len(lines) and (not lines[i].strip() or len(lines[i]) - len(lines[i].lstrip()) > indent):
                block.append(lines[i].strip())
                i += 1
        elif dq := re.match(r'^("(?:[^"\\]|\\.)*")(?:\s+#.*)?$', value):
            block = [json.loads(dq.group(1))]
        elif sq := re.match(r"^'((?:[^']|'')*)'(?:\s+#.*)?$", value):
            block = [sq.group(1).replace("''", "'")]
        else:
            block = [re.sub(r"\s+#.*$", "", value)]
        heredoc: str | None = None
        for line in block:
            if heredoc is not None:
                if line.strip() == heredoc:
                    heredoc = None
                continue
            line = re.sub(r"(^|\s)#.*$", "", line).strip()
            if not line:
                continue
            opener = re.search(r"<<-?\s*(?:'([^']+)'|\"([^\"]+)\"|([^\s;&|<>'\"]+))", line)
            if opener:
                heredoc = opener.group(1) or opener.group(2) or opener.group(3)
            if not re.match(r"(?:echo|printf)\b", line):
                commands.append(line)
    return commands


# Exact commands: extra arguments such as `make check -n` or `--dry-run` do not satisfy a gate.
REQUIRED_CI_GATES = {
    "make check": r"make check",
    "design-token drift": r"python3? scripts/build_tokens\.py --check",
    "design-token lint": r"python3? scripts/check_design_tokens\.py",
    "dashboard typecheck": r"npm --prefix apps/dashboard/web run typecheck",
    "dashboard tests": r"npm --prefix apps/dashboard/web test",
    "browser smoke": r"python3? -m tests\.browser_smoke",
}


class CiGateTests(unittest.TestCase):  # N18
    def missing_gates(self, text: str) -> list[str]:
        commands = workflow_commands(text)
        return [gate for gate, pattern in REQUIRED_CI_GATES.items()
                if not any(re.fullmatch(pattern, command) for command in commands)]

    def test_ci_workflow_runs_required_gates(self) -> None:
        workflow = (ROOT / ".github" / "workflows" / "verify.yml").read_text(encoding="utf-8")
        self.assertEqual(self.missing_gates(workflow), [])
        self.assertRegex(workflow, r"(?m)^permissions:\s*\n\s+contents:\s*read\s*(?:#.*)?$")
        self.assertNotRegex(workflow, r"(?m)^[^#\n]*:\s*write\b")

    def test_gates_in_comments_or_echo_do_not_count(self) -> None:
        fake = "\n".join([
            "permissions:",
            "  contents: read",
            "jobs:",
            "  verify:",
            "    steps:",
            "      # - run: make check",
            "      - run: echo make check",
            "      - name: Pretend",
            "        run: |",
            "          # python scripts/build_tokens.py --check",
            "          echo 'npm --prefix apps/dashboard/web test'",
            "          true  # python -m tests.browser_smoke",
            "      - run: python scripts/check_design_tokens.py",
            "      - run: >",
            "          npm --prefix apps/dashboard/web run typecheck",
        ])
        self.assertEqual(self.missing_gates(fake), ["make check", "design-token drift", "dashboard tests",
                                                    "browser smoke"])

    def test_quoted_scalars_heredocs_and_exact_commands(self) -> None:
        quoted = "\n".join([
            "      - run: \"make check\"",
            "      - run: 'python scripts/build_tokens.py --check'",
            "      - run: python scripts/check_design_tokens.py  # lint",
            "      - run: |",
            "          npm --prefix apps/dashboard/web run typecheck",
            "          npm --prefix apps/dashboard/web test",
            "          python -m tests.browser_smoke",
        ])
        self.assertEqual(self.missing_gates(quoted), [])
        sneaky = "\n".join([
            "      - run: make check -n",
            "      - run: python scripts/build_tokens.py --check --dry-run",
            "      - run: |",
            "          cat <<'EOF' > notes.txt",
            "          python scripts/check_design_tokens.py",
            "          npm --prefix apps/dashboard/web run typecheck",
            "          EOF",
            "          cat <<-DONE",
            "          npm --prefix apps/dashboard/web test",
            "          DONE",
            "          python -m tests.browser_smoke",
        ])
        self.assertEqual(self.missing_gates(sneaky), ["make check", "design-token drift", "design-token lint",
                                                      "dashboard typecheck", "dashboard tests"])

    def test_hyphenated_heredoc_and_commented_quoted_scalar(self) -> None:
        workflow = "\n".join([
            '      - run: "make check"  # required gate',
            "      - run: 'python scripts/build_tokens.py --check' # token gate",
            "      - run: |",
            "          cat <<'end-of-notes'",
            "          python scripts/check_design_tokens.py",
            "          end-of-notes",
            "          npm --prefix apps/dashboard/web run typecheck",
            "          npm --prefix apps/dashboard/web test",
            "          python -m tests.browser_smoke",
        ])
        self.assertEqual(self.missing_gates(workflow), ["design-token lint"])

    def test_round3_ast_and_ts_signature_regressions(self) -> None:
        # N03: match pattern capture invalidates constant timeout
        tree = ast.parse("LIMIT = 10\nmatch x:\n    case LIMIT:\n        pass\n")
        self.assertIs(inv._module_constants(tree)["LIMIT"], inv._REBOUND)
        # N05: annotated alias included in HTTPServer subclass closure
        tree2 = ast.parse(
            "from http.server import HTTPServer\n"
            "class A(HTTPServer): pass\n"
            "class B(A): pass\n"
            "Alias: type[B] = B\n"
        )
        aliases = inv._aliases(tree2)
        self.assertIn("Alias", inv._server_classes(tree2, aliases))
        # N17: TS interface signature does not satisfy focus trap call, but ternary call does
        self.assertFalse(inv._calls_focus_trap("interface Hooks { useFocusTrap(): void }"))
        self.assertFalse(inv._calls_focus_trap("interface Hooks { other(): void, useFocusTrap(): void }"))
        self.assertFalse(inv._calls_focus_trap("interface Hooks {\n  other(): void\n  useFocusTrap(): void\n}"))
        self.assertTrue(inv._calls_focus_trap("useFocusTrap(ref, open);"))
        self.assertTrue(inv._calls_focus_trap("const result = enabled ? useFocusTrap(ref, open) : null;"))
        self.assertTrue(inv._calls_focus_trap("const result = enabled ?\n  useFocusTrap(ref, open) : null;"))


if __name__ == "__main__":
    unittest.main()
