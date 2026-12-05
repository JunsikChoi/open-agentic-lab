#!/usr/bin/env python3
"""Static repository-invariant linter (Python 3.11 standard library only).

Turns the mechanically checkable repository rules into executable checks. Behaviour rules that need
the running code (append-only tables, API headers and write guards, CLI surface, offline tests, CI
gates, domain scope) live in ``tests/test_repo_invariants.py``.

Rules (``[rule]`` tag in each report line):

- N01 ``stdlib-only-runtime``  — Python under apps/ packages/ workers/ scripts/ tests/ imports only
  the standard library or first-party packages; ``pyproject.toml`` declares no dependencies.
- N02 ``no-dynamic-exec``      — no ``eval``/``exec``/``compile``/``__import__``, ``os.system``/
  ``popen``/``exec*``/``spawn*``/``posix_spawn*``/``fork``, ``pickle``/``marshal`` loads, or a
  ``shell=`` keyword other than literal ``False``.
- N03 ``process-spawn``        — ``subprocess``/``multiprocessing``/``pty`` only in the three worker
  launchers (each ``subprocess.run`` passes literal ``env={}``, ``cwd="/"``, ``close_fds=True`` and a
  ``timeout``) and in this script (a literal ``git ls-files`` argv only).
- N04 ``network-egress``       — network modules only in the reviewed files of ``NETWORK_ALLOWLIST``;
  discovery lookups issue literal ``"GET"`` requests only.
- N05 ``loopback-bind``        — every ``*HTTPServer`` binds ``"127.0.0.1"``; no wildcard addresses.
- N06 ``portal-boundary``      — the public portal builder takes no private-lab input and
  ``portal.js`` makes no network call or raw-HTML write.
- ``unscanned-source``          — tracked Python under a skipped directory name (``venv/``,
  ``node_modules/``) is reported instead of silently escaping N01–N06.
- N07 ``private-artifact``     — no tracked ``.env``, key, database or private lab directory.
- N08 ``secret``               — no tracked credential patterns or personal home-directory paths.
- N15 ``ui-raw-html`` / ``ui-egress`` — no raw-HTML sinks or dynamic code in the dashboard; network
  calls only in ``src/api.ts``.
- N16 ``ui-raw-control``       — raw ``<button|input|select|textarea>`` counts never grow (ratchet).
- N17 ``ds-boundary`` / ``overlay-trap`` / ``typography`` — primitives via the design-system barrel
  (tests included),
  dialogs use ``useFocusTrap``, ``index.css`` keeps Korean line breaking and tabular numerals.
- N20 ``doc-allowlist`` / ``doc-budget`` — tracked Markdown and agent rule/skill files are pinned with
  per-file byte ceilings; README/AGENTS/SECURITY/CONTRIBUTING/LICENSE exist.
- N21 ``doc-ref``              — relative Markdown links, ``#anchors``, test-module references and
  ``docs/*.md`` references in Python resolve (``LEGACY_KNOWN_BROKEN_REFS`` is a shrinking ratchet).

Fail closed: a missing required path, a symlink in a scanned tree or tracked path, an unparsable file,
or a failing ``git ls-files`` is itself a violation.

Usage::

    python3 scripts/check_repo_invariants.py              # check the repository
    python3 scripts/check_repo_invariants.py --root PATH  # check another checkout (tests)

Exit status: 0 when clean, 1 when any violation is found (one ``path:line: [rule] message`` per line
on stderr), 2 on a usage error.
"""

from __future__ import annotations

import argparse
import ast
import os
import re
import subprocess
import sys
import tomllib
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote

REPO_ROOT = Path(__file__).resolve().parent.parent
PY_TREES = ("apps", "packages", "workers", "scripts", "tests")
RUNTIME_TREES = ("apps", "packages", "workers", "scripts")
FIRST_PARTY = {"apps", "packages", "workers", "scripts", "tests", "examples"}
EXCLUDED_DIRS = {
    "node_modules", "__pycache__", ".venv", "venv", ".git", ".mypy_cache", ".ruff_cache", ".pytest_cache",
}
UI_SRC = "apps/dashboard/web/src"
UI_INDEX_CSS = f"{UI_SRC}/index.css"
PORTAL_DIR = "apps/portal"
PORTAL_JS = f"{PORTAL_DIR}/portal.js"
REQUIRED_DIRS = (*PY_TREES, UI_SRC, PORTAL_DIR)
REQUIRED_FILES = ("pyproject.toml", UI_INDEX_CSS, PORTAL_JS)

# N01
THIRD_PARTY_ALLOWLIST: dict[str, set[str]] = {"tests/browser_smoke.py": {"playwright"}}

# N02
BANNED_BUILTINS = {"eval", "exec", "compile", "__import__"}
BANNED_CALLS = {
    "os.system", "os.popen", "os.fork", "os.forkpty", "pickle.load", "pickle.loads", "marshal.load",
    "marshal.loads", "builtins.eval", "builtins.exec", "builtins.compile", "builtins.__import__",
}
BANNED_CALL_PREFIXES = ("os.exec", "os.spawn", "os.posix_spawn")

# N03
SPAWN_MODULES = {"subprocess", "multiprocessing", "pty"}
WORKER_LAUNCHERS = {"workers/fixture.py", "workers/camels_kr.py", "workers/variable_stars.py"}
SELF_PATH = "scripts/check_repo_invariants.py"

# N04
NETWORK_MODULES = (
    "socket", "ssl", "http.client", "http.server", "urllib.request", "ftplib", "smtplib", "poplib",
    "imaplib", "telnetlib", "xmlrpc", "asyncio", "socketserver", "webbrowser",
)
NETWORK_ALLOWLIST: dict[str, set[str]] = {
    "packages/discovery/arxiv.py": {"http.client"},
    "packages/discovery/metadata.py": {"http.client"},
    "packages/providers/local.py": {"http.client", "socket"},
    "packages/providers/openai_compat.py": {"http.client", "socket", "ssl"},
    "apps/api/server.py": {"http.server"},
}
GET_ONLY_FILES = {"packages/discovery/arxiv.py", "packages/discovery/metadata.py"}

# N05
WILDCARD_HOSTS = {"0.0.0.0", "::"}

# N06
PORTAL_DISCOVERY_FORBIDDEN = {"arxiv", "metadata", "synthesis"}
PORTAL_FORBIDDEN_NAMES = {
    "Store", "workflow", "workbench", "workspace", "config", "providers", "arxiv", "metadata", "synthesis",
}
PORTAL_STORE_NAMES = {"DOMAINS"}
PORTAL_JS_FORBIDDEN = ("fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon", "eval(", "new Function", "innerHTML")

# N07
PRIVATE_TOP_DIRS = {".lab", "data", "outputs", "artifacts", "exports", "uploads", "work"}
PRIVATE_NAME_RE = re.compile(r"(?:^\.env(?:\..*)?$|\.(?:pem|key)$|\.(?:sqlite\d*|db)(?:$|[-.]))", re.I)
PRIVATE_NAME_ALLOWLIST = {".env.example"}

# N08 — patterns are assembled so this file does not match its own source.
SECRET_PATTERNS = (
    ("private key", re.compile("-----BEGIN (?:[A-Z0-9]+ )*" + "PRIVATE KEY-----")),
    ("API key", re.compile(r"(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{32,}")),
    ("GitHub token", re.compile(r"(?<![A-Za-z0-9_])ghp_[A-Za-z0-9]{36}")),
    ("GitHub token", re.compile(r"(?<![A-Za-z0-9_])" + "github" + r"_pat_[A-Za-z0-9_]{20,}")),
    ("AWS access key", re.compile(r"(?<![A-Z0-9])AKIA[0-9A-Z]{16}(?![A-Z0-9])")),
    ("Google API key", re.compile(r"(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{35}")),
)
HOME_PATH_RE = re.compile(r"/(?:home|Users)/[A-Za-z0-9._-]+/")
HOME_PATH_EXEMPT = ("tests/", "apps/dashboard/static/", "apps/dashboard/web/package-lock.json")
MAX_SCAN_BYTES = 4 * 1024 * 1024

# N15
UI_EXCLUDED_DIRS = {"__tests__", "test"}
UI_HTML_SINKS = (
    ("dangerouslySetInnerHTML", re.compile(r"\bdangerouslySetInnerHTML\b")),
    (".innerHTML", re.compile(r"\.innerHTML\b")),
    ("eval(", re.compile(r"(?<![\w$.])eval\s*\(")),
    ("new Function(", re.compile(r"\bnew\s+Function\s*\(")),
)
UI_EGRESS = (
    ("fetch(", re.compile(r"(?<![\w$])fetch\s*\(")),
    ("WebSocket", re.compile(r"\bWebSocket\b")),
    ("EventSource", re.compile(r"\bEventSource\b")),
    ("sendBeacon", re.compile(r"\bsendBeacon\b")),
)
UI_EGRESS_ALLOWED = {f"{UI_SRC}/api.ts"}

# N16 — exact per-file counts on the Stage 2 baseline. Lower an entry when a file improves; never raise one.
RAW_CONTROL_RE = re.compile(r"(?<![\w.$])<(?:button|input|select|textarea)\b")
RAW_CONTROL_EXEMPT = {f"{UI_SRC}/pages/DesignSystemShowcasePage.tsx"}
RAW_CONTROL_BASELINE: dict[str, int] = {
    "apps/dashboard/web/src/components/CommandPalette.tsx": 2,
    "apps/dashboard/web/src/components/DiscoveryImportTab.tsx": 1,
    "apps/dashboard/web/src/components/Layout.tsx": 5,
    "apps/dashboard/web/src/components/discovery/ArxivPaperList.tsx": 3,
    "apps/dashboard/web/src/components/discovery/DiscoveryCatalogueTab.tsx": 2,
    "apps/dashboard/web/src/components/discovery/DomainPills.tsx": 1,
    "apps/dashboard/web/src/components/settings/ProviderSettingsPanel.tsx": 1,
    "apps/dashboard/web/src/components/viz/AnalysisRunsSection.tsx": 1,
    "apps/dashboard/web/src/components/viz/ProvenanceNodeButtons.tsx": 1,
    "apps/dashboard/web/src/components/viz/ProvenanceToolbar.tsx": 5,
    "apps/dashboard/web/src/components/viz/ProviderRunsSection.tsx": 2,
    "apps/dashboard/web/src/components/viz/vizTable.tsx": 1,
    "apps/dashboard/web/src/components/workbench/AgentAssistPanel.tsx": 2,
    "apps/dashboard/web/src/components/workbench/IndependentReproductionCard.tsx": 1,
    "apps/dashboard/web/src/components/workbench/InspectorRail.tsx": 1,
    "apps/dashboard/web/src/components/workbench/JournalTab.tsx": 1,
    "apps/dashboard/web/src/components/workbench/RecordChip.tsx": 2,
    "apps/dashboard/web/src/components/workbench/RecordDrawerSections.tsx": 1,
    "apps/dashboard/web/src/components/workbench/ReservedBasinEvaluationCard.tsx": 1,
    "apps/dashboard/web/src/components/workbench/StructuredClaimsEditor.tsx": 1,
    "apps/dashboard/web/src/pages/ProjectsPage.tsx": 2,
}

# N17
DS_DIR = f"{UI_SRC}/design-system/"
DS_DEEP_IMPORT_ALLOWED = {f"{UI_SRC}/pages/DesignSystemShowcasePage.tsx"}
DS_DEEP_IMPORT_RE = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(?\s*)['"][^'"]*design-system/primitives""")
OVERLAY_RE = re.compile(r"""\brole\s*=\s*\{?\s*['"](?:dialog|alertdialog)['"]|\baria-modal\b""")
FOCUS_TRAP_RE = re.compile(r"\buseFocusTrap\s*\(")
TYPOGRAPHY_REQUIRED = (re.compile(r"word-break\s*:\s*keep-all"), re.compile(r"tabular-nums"))

# N20 — tracked Markdown allowlist with byte ceilings (Stage 2: exact current size; Stage 4 tightens).
REQUIRED_DOCS = ("README.md", "AGENTS.md", "SECURITY.md", "CONTRIBUTING.md", "LICENSE")
DOC_BUDGET: dict[str, int] = {
    "AGENTS.md": 3762,
    "CONTRIBUTING.md": 3478,
    "DESIGN.md": 13664,
    "README.md": 8844,
    "SECURITY.md": 2926,
    "apps/api/README.md": 840,
    "apps/dashboard/README.md": 5785,
    "apps/portal/README.md": 1751,
    "catalog/README.md": 3439,
    "docs/AGENT_ROLES.md": 13226,
    "docs/ARCHITECTURE.md": 6944,
    "docs/ASTRA_HANDOFF.md": 8902,
    "docs/CAMELS_KR_PILOT.md": 11530,
    "docs/COMMUNITY_PORTAL.md": 22179,
    "docs/DASHBOARD.md": 46843,
    "docs/DISCOVERY_ENGINE.md": 14333,
    "docs/IMPLEMENTATION_PLAN.md": 12834,
    "docs/LOCAL_WORKFLOW.md": 8255,
    "docs/METADATA_LOOKUP.md": 4676,
    "docs/ODS_CI_PATCH_PROPOSAL.md": 4628,
    "docs/PUBLICATION.md": 6329,
    "docs/RESEARCH_PROTOCOL.md": 25043,
    "docs/ROADMAP.md": 3110,
    "docs/VARIABLE_STARS_PILOT.md": 10724,
    "docs/decisions/0001-local-foundation.md": 3331,
    "docs/decisions/0002-bounded-metadata.md": 1298,
    "docs/decisions/0003-local-models.md": 1594,
    "docs/decisions/0004-interactive-dashboard.md": 2151,
    "docs/decisions/0005-domains-discovery-providers.md": 9132,
    "docs/decisions/0006-design-system-ods.md": 4741,
    "examples/README.md": 1425,
    "packages/discovery/README.md": 1069,
    "packages/providers/README.md": 1378,
    "packages/research_core/README.md": 2915,
    "workers/README.md": 2481,
}
AGENT_FILE_RE = re.compile(
    r"(?:^|/)(?:CLAUDE\.md|GEMINI\.md|[^/]*SKILL[^/]*|\.cursor[^/]*|[^/]*\.mdc|copilot-instructions[^/]*)(?:/|$)",
    re.I,
)

# N21
LEGACY_KNOWN_BROKEN_REFS: set[tuple[str, str]] = {
    ("docs/VARIABLE_STARS_PILOT.md", "#integration-pending"),
    ("docs/DASHBOARD.md", "tests.test_dashboard_languages"),
}
MD_LINK_RE = re.compile(r"!?\[(?:[^\[\]]|\[[^\[\]]*\])*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+(?:\"[^\"]*\"|'[^']*'))?\s*\)")
MD_REFDEF_RE = re.compile(r"^\s{0,3}\[[^\]]+\]:\s*(<[^>]*>|\S+)")
MD_HTML_ANCHOR_RE = re.compile(r"""<a\s+[^>]*?(?:name|id)\s*=\s*["']([^"']+)["']""", re.I)
MD_HEADING_RE = re.compile(r"^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$")
TEST_MODULE_REFS = (re.compile(r"\btests\.(test_\w+)"), re.compile(r"\btests/(test_\w+)\.py\b"))
PY_DOC_REF_RE = re.compile(r"(?<![\w/.-])(docs/[\w./-]+?\.md)\b")
SCHEME_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*:")


@dataclass(frozen=True, order=True)
class Violation:
    path: str
    line: int
    rule: str
    message: str

    def __str__(self) -> str:
        return f"{self.path}:{self.line}: [{self.rule}] {self.message}"


# ---------------------------------------------------------------------------------------------------
# Inputs: filesystem walk (fail closed on symlinks/missing roots) and git-tracked paths
# ---------------------------------------------------------------------------------------------------


def _symlink_ancestor(root: Path, rel: str) -> str | None:
    current = root
    for part in Path(rel).parts:
        current = current / part
        if current.is_symlink():
            return current.relative_to(root).as_posix()
    return None


def collect(root: Path) -> tuple[list[str], list[Violation]]:
    """Every regular file under the scanned trees (relative posix paths) plus fail-closed problems."""
    root = Path(root)
    problems: list[Violation] = []
    for rel in (*REQUIRED_DIRS, *REQUIRED_FILES):
        link = _symlink_ancestor(root, rel)
        if link is not None:
            problems.append(Violation(link, 1, "symlink", "required path or ancestor is a symlink"))
            continue
        path = root / rel
        want_dir = rel in REQUIRED_DIRS
        if not path.exists():
            problems.append(Violation(rel, 1, "missing-source", "required path is missing"))
        elif want_dir and not path.is_dir():
            problems.append(Violation(rel, 1, "missing-source", "expected a directory"))
        elif not want_dir and not path.is_file():
            problems.append(Violation(rel, 1, "missing-source", "expected a regular file"))
    files: list[str] = []
    for tree in PY_TREES:
        base = root / tree
        if base.is_symlink() or not base.is_dir():
            continue
        for current, dirnames, filenames in os.walk(base, followlinks=False):
            here = Path(current)
            for name in sorted(dirnames):
                if (here / name).is_symlink():
                    rel = (here / name).relative_to(root).as_posix()
                    problems.append(Violation(rel, 1, "symlink", "symlinked directory in a scanned tree"))
            dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDED_DIRS and not (here / d).is_symlink())
            for name in sorted(filenames):
                path = here / name
                rel = path.relative_to(root).as_posix()
                if path.is_symlink():
                    problems.append(Violation(rel, 1, "symlink", "symlinked file in a scanned tree"))
                elif path.is_file():
                    files.append(rel)
    return files, problems


def git_tracked(root: Path) -> list[str] | None:
    """Tracked paths relative to ``root``; None when git is unavailable or fails (callers fail closed)."""
    try:
        result = subprocess.run(["git", "ls-files", "-z", "--cached"], cwd=root,
                                capture_output=True, check=False, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    try:
        names = result.stdout.decode("utf-8").split("\0")
    except UnicodeDecodeError:
        return None
    return sorted(name for name in names if name)


def _read_text(root: Path, rel: str) -> str | None:
    try:
        raw = (root / rel).read_bytes()
    except OSError:
        return None
    if len(raw) > MAX_SCAN_BYTES or b"\0" in raw[:8192]:
        return None
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return None


def _tracked_problems(root: Path, tracked: list[str]) -> list[Violation]:
    problems = []
    for rel in tracked:
        link = _symlink_ancestor(root, rel)
        if link is not None:
            problems.append(Violation(link, 1, "symlink", "tracked path or ancestor is a symlink"))
    return sorted(set(problems))


def _in_tree(rel: str, trees: tuple[str, ...]) -> bool:
    return any(rel == tree or rel.startswith(tree + "/") for tree in trees)


# ---------------------------------------------------------------------------------------------------
# Python AST helpers
# ---------------------------------------------------------------------------------------------------


def _parse(root: Path, rel: str) -> tuple[ast.Module | None, list[Violation]]:
    try:
        source = (root / rel).read_text(encoding="utf-8")
        return ast.parse(source, filename=rel), []
    except (OSError, UnicodeDecodeError, SyntaxError, ValueError) as exc:
        line = getattr(exc, "lineno", None) or 1
        return None, [Violation(rel, line, "parse-error", f"cannot parse Python source: {type(exc).__name__}")]


def _py_files(files: list[str], trees: tuple[str, ...]) -> list[str]:
    return [rel for rel in files if rel.endswith(".py") and _in_tree(rel, trees)]


def _aliases(tree: ast.AST) -> dict[str, str]:
    """Map local names bound by imports to fully qualified names (``sp`` -> ``subprocess``)."""
    names: dict[str, str] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.asname:
                    names[alias.asname] = alias.name
                else:
                    top = alias.name.split(".")[0]
                    names[top] = top
        elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
            for alias in node.names:
                names[alias.asname or alias.name] = f"{node.module}.{alias.name}"
    return names


def _qualname(node: ast.AST, aliases: dict[str, str]) -> str | None:
    parts: list[str] = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if not isinstance(node, ast.Name):
        return None
    base = aliases.get(node.id, node.id)
    return ".".join([base, *reversed(parts)])


def _imported_modules(tree: ast.AST) -> list[tuple[int, str, int]]:
    """(line, module-or-module.name, level) for every import; ``from a import b`` yields ``a.b``."""
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found += [(node.lineno, alias.name, 0) for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            for alias in node.names:
                found.append((node.lineno, f"{module}.{alias.name}" if module else alias.name, node.level))
    return found


def _kw(call: ast.Call, name: str) -> ast.keyword | None:
    return next((kw for kw in call.keywords if kw.arg == name), None)


def _const(node: ast.AST | None, value: object) -> bool:
    return isinstance(node, ast.Constant) and type(node.value) is type(value) and node.value == value


# ---------------------------------------------------------------------------------------------------
# N01–N06: Python AST rules
# ---------------------------------------------------------------------------------------------------


def check_stdlib_only(root: Path, files: list[str]) -> list[Violation]:
    out: list[Violation] = []
    stdlib = set(sys.stdlib_module_names) | {"__future__"}
    for rel in _py_files(files, PY_TREES):
        tree, problems = _parse(root, rel)
        out += problems
        if tree is None:
            continue
        allowed = stdlib | FIRST_PARTY | THIRD_PARTY_ALLOWLIST.get(rel, set())
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                tops = [alias.name.split(".")[0] for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and not node.level and node.module:
                tops = [node.module.split(".")[0]]
            else:
                continue
            for top in tops:
                if top not in allowed:
                    out.append(Violation(rel, node.lineno, "stdlib-only-runtime", f"third-party import '{top}'"))
    out += check_pyproject(root)
    return out


def check_pyproject(root: Path) -> list[Violation]:
    path = root / "pyproject.toml"
    if path.is_symlink() or not path.is_file():
        return [Violation("pyproject.toml", 1, "stdlib-only-runtime", "pyproject.toml is missing")]
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError):
        return [Violation("pyproject.toml", 1, "stdlib-only-runtime", "pyproject.toml cannot be parsed")]
    project = data.get("project")
    if not isinstance(project, dict) or project.get("dependencies") != []:
        return [Violation("pyproject.toml", 1, "stdlib-only-runtime",
                          "project.dependencies must be an explicit empty list")]
    return []


def check_dynamic_exec(root: Path, files: list[str]) -> list[Violation]:
    out: list[Violation] = []
    for rel in _py_files(files, RUNTIME_TREES):
        tree, problems = _parse(root, rel)
        out += problems
        if tree is None:
            continue
        aliases = _aliases(tree)
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            name = _qualname(func, aliases)
            if isinstance(func, ast.Name) and func.id in BANNED_BUILTINS and func.id not in aliases:
                out.append(Violation(rel, node.lineno, "no-dynamic-exec", f"call to builtin '{func.id}'"))
            elif name and (name in BANNED_CALLS or name.startswith(BANNED_CALL_PREFIXES)):
                out.append(Violation(rel, node.lineno, "no-dynamic-exec", f"call to '{name}'"))
            shell = _kw(node, "shell")
            if shell is not None and not _const(shell.value, False):
                out.append(Violation(rel, node.lineno, "no-dynamic-exec", "shell= must be literal False"))
    return out


def _worker_run_problems(call: ast.Call) -> list[str]:
    problems = []
    env = _kw(call, "env")
    if env is None or not (isinstance(env.value, ast.Dict) and not env.value.keys):
        problems.append("env={} (literal empty dict)")
    if not _const(getattr(_kw(call, "cwd"), "value", None), "/"):
        problems.append('cwd="/"')
    if not _const(getattr(_kw(call, "close_fds"), "value", None), True):
        problems.append("close_fds=True")
    if _kw(call, "timeout") is None:
        problems.append("timeout=")
    if _kw(call, "shell") is not None:
        problems.append("no shell=")
    if any(kw.arg is None for kw in call.keywords):
        problems.append("no **kwargs")
    return problems


def _is_git_ls_files_argv(call: ast.Call) -> bool:
    if not call.args or not isinstance(call.args[0], ast.List):
        return False
    elts = call.args[0].elts
    return (len(elts) >= 2 and all(isinstance(e, ast.Constant) and isinstance(e.value, str) for e in elts)
            and elts[0].value == "git" and elts[1].value == "ls-files")


def check_process_spawn(root: Path, files: list[str]) -> list[Violation]:
    out: list[Violation] = []
    allowed_importers = WORKER_LAUNCHERS | {SELF_PATH}
    for rel in _py_files(files, RUNTIME_TREES):
        tree, problems = _parse(root, rel)
        out += problems
        if tree is None:
            continue
        for line, module, level in _imported_modules(tree):
            if level == 0 and module.split(".")[0] in SPAWN_MODULES and rel not in allowed_importers:
                out.append(Violation(rel, line, "process-spawn", f"process-spawning import '{module}' outside "
                                     "the reviewed worker launchers"))
        if rel not in allowed_importers:
            continue
        aliases = _aliases(tree)
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            name = _qualname(node.func, aliases) or ""
            if name.split(".")[0] not in SPAWN_MODULES:
                continue
            if rel == SELF_PATH:
                if name not in ("subprocess.run", "subprocess.check_output") or not _is_git_ls_files_argv(node) \
                        or _kw(node, "shell") is not None or any(kw.arg is None for kw in node.keywords):
                    out.append(Violation(rel, node.lineno, "process-spawn",
                                         "only subprocess.run/check_output with a literal ['git', 'ls-files', ...]"))
                continue
            if name != "subprocess.run":
                out.append(Violation(rel, node.lineno, "process-spawn",
                                     f"'{name}' is not allowed; launch workers with subprocess.run"))
                continue
            missing = _worker_run_problems(node)
            if missing:
                out.append(Violation(rel, node.lineno, "process-spawn",
                                     "subprocess.run must pass " + ", ".join(missing)))
    return out


def _network_module(name: str) -> str | None:
    for module in NETWORK_MODULES:
        if name == module or name.startswith(module + "."):
            return module
    return None


def check_network_egress(root: Path, files: list[str]) -> list[Violation]:
    out: list[Violation] = []
    for rel in _py_files(files, RUNTIME_TREES):
        tree, problems = _parse(root, rel)
        out += problems
        if tree is None:
            continue
        allowed = NETWORK_ALLOWLIST.get(rel, set())
        for line, name, level in _imported_modules(tree):
            if level:
                continue
            if name in ("http", "urllib", "xmlrpc"):
                out.append(Violation(rel, line, "network-egress",
                                     f"bare 'import {name}'; import the specific submodule"))
                continue
            module = _network_module(name)
            if module and module not in allowed:
                out.append(Violation(rel, line, "network-egress", f"network module '{module}' is not allowlisted "
                                     "for this file; a new egress surface requires an ADR and allowlist edit"))
        if rel in GET_ONLY_FILES:
            for node in ast.walk(tree):
                if (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                        and node.func.attr == "request"
                        and not (node.args and _const(node.args[0], "GET"))):
                    out.append(Violation(rel, node.lineno, "network-egress",
                                         "discovery lookups may only issue literal \"GET\" requests"))
    return out


def check_loopback_bind(root: Path, files: list[str]) -> list[Violation]:
    out: list[Violation] = []
    for rel in _py_files(files, ("apps", "packages")):
        tree, problems = _parse(root, rel)
        out += problems
        if tree is None:
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value in WILDCARD_HOSTS:
                out.append(Violation(rel, node.lineno, "loopback-bind", f"wildcard address '{node.value}'"))
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            fname = func.id if isinstance(func, ast.Name) else func.attr if isinstance(func, ast.Attribute) else ""
            if not fname.endswith("HTTPServer"):
                continue
            target = node.args[0] if node.args else None
            if not (isinstance(target, ast.Tuple) and target.elts and _const(target.elts[0], "127.0.0.1")):
                out.append(Violation(rel, node.lineno, "loopback-bind",
                                     f"{fname} must bind a literal ('127.0.0.1', port) address"))
    return out


def _portal_import_problem(name: str, level: int) -> str | None:
    stdlib = set(sys.stdlib_module_names) | {"__future__"}
    if level:
        return None if level == 1 else "relative import outside apps.portal"
    parts = name.split(".")
    if parts[0] in stdlib:
        return None
    if name == "apps.portal" or name.startswith("apps.portal."):
        return None
    if parts[:2] == ["packages", "discovery"]:
        if len(parts) >= 3 and parts[2] in PORTAL_DISCOVERY_FORBIDDEN:
            return f"'{name}' reads private lab or network sources"
        return None
    if parts[:3] == ["packages", "research_core", "store"] and len(parts) == 4 and parts[3] in PORTAL_STORE_NAMES:
        return None
    return f"'{name}' is outside the public portal boundary"


def check_portal_boundary(root: Path, files: list[str]) -> list[Violation]:
    out: list[Violation] = []
    portal_py = [rel for rel in files if rel.endswith(".py") and rel.startswith(PORTAL_DIR + "/")
                 and rel.count("/") == PORTAL_DIR.count("/") + 1]
    for rel in portal_py:
        tree, problems = _parse(root, rel)
        out += problems
        if tree is None:
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    problem = _portal_import_problem(alias.name, 0)
                    if problem is None and alias.name.startswith("packages.research_core"):
                        problem = "use 'from packages.research_core.store import DOMAINS' only"
                    if problem:
                        out.append(Violation(rel, node.lineno, "portal-boundary", problem))
            elif isinstance(node, ast.ImportFrom):
                module = node.module or ""
                for alias in node.names:
                    full = f"{module}.{alias.name}" if module else alias.name
                    problem = _portal_import_problem(full, node.level)
                    if (problem is None and module.split(".")[0] not in sys.stdlib_module_names
                            and alias.name in PORTAL_FORBIDDEN_NAMES):
                        problem = f"'{alias.name}' reads private lab state"
                    if problem:
                        out.append(Violation(rel, node.lineno, "portal-boundary", problem))
    portal_js = root / PORTAL_JS
    if portal_js.is_file() and not portal_js.is_symlink():
        text = strip_js_comments(portal_js.read_text(encoding="utf-8"))
        for token in PORTAL_JS_FORBIDDEN:
            start = 0
            while (index := text.find(token, start)) >= 0:
                out.append(Violation(PORTAL_JS, text.count("\n", 0, index) + 1, "portal-boundary",
                                     f"portal.js must not use '{token}'"))
                start = index + len(token)
    return out


# ---------------------------------------------------------------------------------------------------
# N07–N08: tracked-file rules
# ---------------------------------------------------------------------------------------------------


def check_unscanned_sources(tracked: list[str]) -> list[Violation]:
    """Tracked Python under a skipped directory name (``venv/``, ``node_modules/``) would evade N01-N06."""
    out = []
    for rel in tracked:
        parts = rel.split("/")
        if rel.endswith(".py") and _in_tree(rel, PY_TREES) and any(p in EXCLUDED_DIRS for p in parts[:-1]):
            out.append(Violation(rel, 1, "unscanned-source", "tracked Python under an excluded directory name"))
    return out


def check_private_artifacts(tracked: list[str]) -> list[Violation]:
    out = []
    for rel in tracked:
        parts = rel.split("/")
        name = parts[-1]
        if len(parts) > 1 and parts[0] in PRIVATE_TOP_DIRS:
            out.append(Violation(rel, 1, "private-artifact", f"tracked path inside private '{parts[0]}/'"))
        elif name not in PRIVATE_NAME_ALLOWLIST and PRIVATE_NAME_RE.search(name):
            out.append(Violation(rel, 1, "private-artifact", "tracked environment, key or database file"))
    return out


def check_secrets(root: Path, tracked: list[str]) -> list[Violation]:
    out = []
    for rel in tracked:
        path = root / rel
        if path.is_symlink() or not path.is_file():
            continue
        text = _read_text(root, rel)
        if text is None:
            continue
        for label, pattern in SECRET_PATTERNS:
            for match in pattern.finditer(text):
                line = text.count("\n", 0, match.start()) + 1
                out.append(Violation(rel, line, "secret", f"possible {label} '{match.group()[:4]}…' (redacted)"))
        if not rel.startswith(HOME_PATH_EXEMPT):
            for match in HOME_PATH_RE.finditer(text):
                line = text.count("\n", 0, match.start()) + 1
                out.append(Violation(rel, line, "secret", "personal home-directory path (redacted)"))
    return out


# ---------------------------------------------------------------------------------------------------
# N15–N17: dashboard UI rules
# ---------------------------------------------------------------------------------------------------


def strip_js_comments(text: str) -> str:
    """Blank out // and /* */ comments (keeping newlines and string/template literals intact)."""
    out: list[str] = []
    i, n = 0, len(text)
    quote: str | None = None
    while i < n:
        ch = text[i]
        if quote:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if ch == quote or (ch == "\n" and quote != "`"):
                quote = None
            i += 1
            continue
        if ch in "'\"`":
            quote = ch
            out.append(ch)
            i += 1
        elif text.startswith("//", i):
            end = text.find("\n", i)
            end = n if end < 0 else end
            out.append(" " * (end - i))
            i = end
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            end = n if end < 0 else end + 2
            out.append("".join(c if c == "\n" else " " for c in text[i:end]))
            i = end
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def _ui_files(files: list[str], suffixes: tuple[str, ...], *, include_tests: bool = False) -> list[str]:
    out = []
    for rel in files:
        if not rel.startswith(UI_SRC + "/") or not rel.endswith(suffixes):
            continue
        inner = rel[len(UI_SRC) + 1:].split("/")[:-1]
        if not include_tests and any(part in UI_EXCLUDED_DIRS for part in inner):
            continue
        out.append(rel)
    return out


def _line(text: str, index: int) -> int:
    return text.count("\n", 0, index) + 1


def check_ui_html_egress(root: Path, files: list[str]) -> list[Violation]:
    out = []
    for rel in _ui_files(files, (".ts", ".tsx")):
        text = strip_js_comments((root / rel).read_text(encoding="utf-8"))
        for label, pattern in UI_HTML_SINKS:
            for match in pattern.finditer(text):
                out.append(Violation(rel, _line(text, match.start()), "ui-raw-html",
                                     f"'{label}' renders or executes untrusted text"))
        if rel in UI_EGRESS_ALLOWED:
            continue
        for label, pattern in UI_EGRESS:
            for match in pattern.finditer(text):
                out.append(Violation(rel, _line(text, match.start()), "ui-egress",
                                     f"'{label}' outside src/api.ts"))
    return out


def raw_control_counts(root: Path, files: list[str]) -> dict[str, int]:
    counts = {}
    for rel in _ui_files(files, (".tsx",)):
        if rel.startswith(DS_DIR) or rel in RAW_CONTROL_EXEMPT:
            continue
        text = strip_js_comments((root / rel).read_text(encoding="utf-8"))
        hits = len(RAW_CONTROL_RE.findall(text))
        if hits:
            counts[rel] = hits
    return counts


def check_ui_raw_controls(root: Path, files: list[str], baseline: dict[str, int] | None = None) -> list[Violation]:
    baseline = RAW_CONTROL_BASELINE if baseline is None else baseline
    out = []
    counts = raw_control_counts(root, files)
    for rel, hits in sorted(counts.items()):
        allowed = baseline.get(rel, 0)
        if hits > allowed:
            out.append(Violation(rel, 1, "ui-raw-control", f"{hits} raw form controls exceed the baseline {allowed}; "
                                 "use ODS design-system primitives"))
    for rel, allowed in sorted(baseline.items()):
        hits = counts.get(rel, 0)
        if hits < allowed:
            out.append(Violation(rel, 1, "ui-raw-control", f"{hits} raw form controls is below the baseline {allowed}; "
                                 "lower RAW_CONTROL_BASELINE to lock in the improvement"))
    return out


def check_ui_ds_boundary(root: Path, files: list[str]) -> list[Violation]:
    out = []
    production = set(_ui_files(files, (".ts", ".tsx")))
    for rel in _ui_files(files, (".ts", ".tsx"), include_tests=True):
        if rel.startswith(DS_DIR):
            continue
        text = strip_js_comments((root / rel).read_text(encoding="utf-8"))
        if rel not in DS_DEEP_IMPORT_ALLOWED:
            for match in DS_DEEP_IMPORT_RE.finditer(text):
                out.append(Violation(rel, _line(text, match.start()), "ds-boundary",
                                     "import primitives from the design-system barrel, not design-system/primitives"))
        overlay = OVERLAY_RE.search(text) if rel in production else None
        if overlay and not FOCUS_TRAP_RE.search(text):
            out.append(Violation(rel, _line(text, overlay.start()), "overlay-trap",
                                 "dialog or aria-modal surface must call useFocusTrap"))
    css = root / UI_INDEX_CSS
    if css.is_file() and not css.is_symlink():
        text = css.read_text(encoding="utf-8")
        for pattern in TYPOGRAPHY_REQUIRED:
            if not pattern.search(text):
                out.append(Violation(UI_INDEX_CSS, 1, "typography", f"index.css must keep '{pattern.pattern}'"))
    return out


# ---------------------------------------------------------------------------------------------------
# N20–N21: documentation rules
# ---------------------------------------------------------------------------------------------------


def check_agent_docs(root: Path, tracked: list[str], budget: dict[str, int] | None = None) -> list[Violation]:
    budget = DOC_BUDGET if budget is None else budget
    out = []
    tracked_set = set(tracked)
    for rel in REQUIRED_DOCS:
        path = root / rel
        if rel not in tracked_set or path.is_symlink() or not path.is_file():
            out.append(Violation(rel, 1, "doc-allowlist", "required repository document is missing or untracked"))
    for rel in tracked:
        is_md = rel.lower().endswith(".md")
        if not is_md and not AGENT_FILE_RE.search(rel):
            continue
        if rel not in budget:
            kind = "agent rule/skill file" if AGENT_FILE_RE.search(rel) else "Markdown file"
            out.append(Violation(rel, 1, "doc-allowlist", f"new {kind} requires an allowlist edit (DOC_BUDGET)"))
            continue
        path = root / rel
        if path.is_symlink() or not path.is_file():
            continue
        size = path.stat().st_size
        if size > budget[rel]:
            out.append(Violation(rel, 1, "doc-budget", f"{size} bytes exceeds the {budget[rel]}-byte ceiling"))
    for rel in sorted(set(budget) - tracked_set):
        out.append(Violation(rel, 1, "doc-allowlist", "allowlisted document is no longer tracked; "
                             "remove it from DOC_BUDGET"))
    return out


def github_slug(heading: str) -> str:
    text = re.sub(r"`([^`]*)`", r"\1", heading)
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.strip().lower()
    kept = []
    for ch in text:
        cat = unicodedata.category(ch)
        if ch in " -_" or cat[0] in "LN" or cat in ("Mn", "Mc"):
            kept.append(ch)
    return "".join(kept).replace(" ", "-")


def markdown_anchors(text: str) -> set[str]:
    anchors: set[str] = set()
    seen: dict[str, int] = {}
    for line in _markdown_prose_lines(text):
        match = MD_HEADING_RE.match(line)
        if match:
            slug = github_slug(match.group(2))
            count = seen.get(slug, 0)
            seen[slug] = count + 1
            anchors.add(slug if count == 0 else f"{slug}-{count}")
        anchors.update(MD_HTML_ANCHOR_RE.findall(line))
    return anchors


def _markdown_prose_lines(text: str) -> list[str]:
    """Lines with fenced code blocks blanked (line numbers preserved)."""
    lines = text.split("\n")
    fence: str | None = None
    out = []
    for line in lines:
        stripped = line.lstrip()
        marker = re.match(r"(`{3,}|~{3,})", stripped)
        if fence is None and marker:
            fence = marker.group(1)[0] * len(marker.group(1))
            out.append("")
        elif fence is not None:
            if stripped.startswith(fence) and not stripped[len(fence):].strip(fence[0]).strip():
                fence = None
            out.append("")
        else:
            out.append(line)
    return out


def _markdown_links(text: str) -> list[tuple[int, str]]:
    links = []
    for number, line in enumerate(_markdown_prose_lines(text), 1):
        line = re.sub(r"(`+)(?:(?!\1).)+?\1", lambda m: " " * len(m.group()), line)
        for match in MD_LINK_RE.finditer(line):
            links.append((number, match.group(1)))
        ref = MD_REFDEF_RE.match(line)
        if ref:
            links.append((number, ref.group(1)))
    return links


def check_doc_refs(root: Path, tracked: list[str],
                   legacy: set[tuple[str, str]] | None = None) -> list[Violation]:
    legacy = LEGACY_KNOWN_BROKEN_REFS if legacy is None else legacy
    broken: list[tuple[str, int, str, str]] = []
    anchor_cache: dict[str, set[str]] = {}
    root_resolved = root.resolve()

    def anchors_of(rel: str) -> set[str]:
        if rel not in anchor_cache:
            anchor_cache[rel] = markdown_anchors(_read_text(root, rel) or "")
        return anchor_cache[rel]

    for rel in tracked:
        lower = rel.lower()
        if not (lower.endswith(".md") or lower.endswith(".py")):
            continue
        path = root / rel
        if path.is_symlink() or not path.is_file():
            continue
        text = _read_text(root, rel)
        if text is None:
            continue
        if lower.endswith(".py"):
            for match in PY_DOC_REF_RE.finditer(text):
                if not (root / match.group(1)).is_file():
                    broken.append((rel, _line(text, match.start()), match.group(1), "referenced document is missing"))
            continue
        for pattern in TEST_MODULE_REFS:
            for match in pattern.finditer(text):
                if not (root / "tests" / f"{match.group(1)}.py").is_file():
                    broken.append((rel, _line(text, match.start()), match.group(0), "test module does not exist"))
        for number, raw in _markdown_links(text):
            target = raw[1:-1] if raw.startswith("<") and raw.endswith(">") else raw
            if not target or SCHEME_RE.match(target) or target.startswith("//"):
                continue
            file_part, _, anchor = target.partition("#")
            file_part = unquote(file_part.split("?", 1)[0])
            if file_part:
                dest = (path.parent / file_part) if not file_part.startswith("/") else root / file_part.lstrip("/")
                try:
                    resolved = dest.resolve()
                except OSError:
                    resolved = dest
                if not resolved.is_relative_to(root_resolved) or not dest.exists():
                    broken.append((rel, number, target, "link target does not exist"))
                    continue
                dest_rel = resolved.relative_to(root_resolved).as_posix()
            else:
                dest_rel = rel
            if anchor and dest_rel.lower().endswith(".md"):
                if unquote(anchor) not in anchors_of(dest_rel) and anchor not in anchors_of(dest_rel):
                    broken.append((rel, number, target, "anchor does not match a heading"))
    out = []
    seen_legacy = set()
    for rel, line, target, message in broken:
        if (rel, target) in legacy:
            seen_legacy.add((rel, target))
            continue
        out.append(Violation(rel, line, "doc-ref", f"{target} -> {message}"))
    for rel, target in sorted(legacy - seen_legacy):
        out.append(Violation(rel, 1, "doc-ref", f"legacy broken reference '{target}' is fixed or gone; "
                             "remove it from LEGACY_KNOWN_BROKEN_REFS"))
    return out


# ---------------------------------------------------------------------------------------------------
# Driver
# ---------------------------------------------------------------------------------------------------


def check(root: Path, tracked: list[str] | None = None) -> list[Violation]:
    root = Path(root)
    files, violations = collect(root)
    violations += check_stdlib_only(root, files)
    violations += check_dynamic_exec(root, files)
    violations += check_process_spawn(root, files)
    violations += check_network_egress(root, files)
    violations += check_loopback_bind(root, files)
    violations += check_portal_boundary(root, files)
    violations += check_ui_html_egress(root, files)
    violations += check_ui_raw_controls(root, files)
    violations += check_ui_ds_boundary(root, files)
    if tracked is None:
        tracked = git_tracked(root)
    if tracked is None:
        violations.append(Violation(".", 1, "git", "git ls-files failed; tracked-file rules cannot run "
                                    "(N07, N08, N20, N21 fail closed)"))
    else:
        violations += _tracked_problems(root, tracked)
        violations += check_unscanned_sources(tracked)
        violations += check_private_artifacts(tracked)
        violations += check_secrets(root, tracked)
        violations += check_agent_docs(root, tracked)
        violations += check_doc_refs(root, tracked)
    return sorted(set(violations))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=REPO_ROOT, help="repository root to check")
    args = parser.parse_args(argv)
    if not args.root.is_dir():
        print(f"error: --root {args.root} is not a directory", file=sys.stderr)
        return 2
    violations = check(args.root)
    for violation in violations:
        print(violation, file=sys.stderr)
    if violations:
        print(f"repo invariants: {len(violations)} violation(s)", file=sys.stderr)
        return 1
    print("repo invariants: 0 violations")
    return 0


if __name__ == "__main__":
    sys.exit(main())
