#!/usr/bin/env python3
"""Static ODS v1.0 design-token governance linter (Python 3.11 standard library only).

Scans the React dashboard source (``apps/dashboard/web/src/``), its HTML shell
(``apps/dashboard/web/index.html``) and the public portal stylesheet (``apps/portal/portal.css``, plus ``fonts.css`` and ``portal.js`` when present) for
the DESIGN.md rules that can be checked without a browser:

1. ``raw-palette``    — raw Tailwind palette utilities (``bg-slate-900``, ``ring-offset-blue-500``,
   ``text-white``, ``dark:bg-[#0f172a]``) instead of ODS semantic tokens;
2. ``raw-hex``        — raw hex colour literals (``#fff``, ``#B8431B``) outside generated token files;
3. ``small-font``     — font sizes below the 12px ``caption`` floor: ``text-[11.5px]``/``text-[0.7rem]``
   classes, (multi-line) CSS ``font-size``/``font`` declarations and JSX ``fontSize`` styles;
4. ``cdn-asset``      — known CDN hosts and any non-loopback remote URL in CSS ``url()``/``@import``
   or HTML ``<link href>``/``<script src>`` (offline sovereignty);
5. ``line-count``     — component/page/design-system modules longer than 400 lines;
6. ``portal-import``  — ``apps/portal/portal.css`` must actively ``@import "./tokens.css"``
   (a commented-out import does not count);
7. ``missing-source`` / ``symlink`` — fail closed when a required path is missing or when a symlink
   appears in the scanned tree (links are never followed or silently skipped).

Generated files (``styles/tokens.css``, ``styles/fonts.css``), tests (``__tests__/``, ``test/``) and
``vite-env.d.ts`` are excluded. Non-colour fragment identifiers such as ``#main-content``,
``#cfg-max-proj``, ``url(#fade)``, ``href="#add"``, HTML entities (``&#8203;``) and ordinal text
(``#1 · claim-2``) are not reported.

Usage::

    python3 scripts/check_design_tokens.py              # lint the repository
    python3 scripts/check_design_tokens.py --root PATH  # lint another checkout (tests)

Exit status: 0 when clean, 1 when any violation is found (one ``path:line: [rule] message`` per
line on stderr), 2 on a usage error.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from bisect import bisect_right
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

REPO_ROOT = Path(__file__).resolve().parent.parent
DASHBOARD_SRC = Path("apps/dashboard/web/src")
DASHBOARD_HTML = Path("apps/dashboard/web/index.html")
PORTAL_CSS = Path("apps/portal/portal.css")
REQUIRED = (DASHBOARD_SRC, DASHBOARD_HTML, PORTAL_CSS)
# Portal v2 companions: scanned when present (self-hosted @font-face rules and the enhancement script).
PORTAL_OPTIONAL = (Path("apps/portal/fonts.css"), Path("apps/portal/portal.js"))
SOURCE_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".css", ".html"}
EXCLUDED_FILES = {Path("styles/tokens.css"), Path("styles/fonts.css")}
EXCLUDED_NAMES = {"vite-env.d.ts"}
EXCLUDED_DIRS = {"__tests__", "test", "node_modules"}
LINE_LIMIT = 400
LINE_LIMIT_DIRS = ("components", "pages", "design-system")

_PALETTE = (
    "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue"
    "|indigo|violet|purple|fuchsia|pink|rose"
)
_UTILITY = (
    "ring-offset|bg|text|border|ring|fill|stroke|from|to|via|divide|outline|accent|shadow|decoration"
    "|caret|placeholder"
)
# Preceded by start, whitespace, a quote, a backtick, `{` or a variant colon (`dark:`, `hover:`).
_CLASS_START = r"(?<![\w$/.-])"
_CLASS_END = r"(?![\w-])"
RAW_PALETTE_RE = re.compile(
    _CLASS_START
    + rf"(?:{_UTILITY})(?:-[xytrbl]|-[se])?-"
    + rf"(?:(?:{_PALETTE})-(?:50|[1-9]00|950)(?:/\d{{1,3}})?|(?:white|black)(?:/\d{{1,3}})?|\[#[0-9a-fA-F]{{3,8}}\])"
    + _CLASS_END
)
# A hex colour: exactly 3, 4, 6 or 8 hex digits, not part of an identifier, entity or URL fragment.
HEX_RE = re.compile(r"(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])")
# Contexts in which a `#xyz` token is a fragment identifier rather than a colour.
FRAGMENT_PREFIX_RE = re.compile(
    r"(?:url\(\s*['\"]?|href\s*=\s*\{?\s*['\"`]|(?:href|hash|xlink:href)\s*:\s*['\"`]"
    r"|getElementById\(\s*['\"`]|querySelector(?:All)?\(\s*['\"`])$"
)
_NUM = r"(\d*\.?\d+)"
SMALL_TEXT_CLASS_RE = re.compile(_CLASS_START + rf"text-\[{_NUM}(px|rem|em)\]")
# `font-size:` / `font:` declarations may span lines; `[^;}]*` stops at the declaration end.
FONT_DECL_RE = re.compile(r"(?<![\w-])font(?:-size)?\s*:\s*([^;{}]*)")
SIZE_RE = re.compile(rf"(?<![\w.-]){_NUM}(px|rem|em)(?![\w-])")
# JSX inline styles: `fontSize: 11`, `fontSize: '11px'`, `fontSize: "0.7rem"`.
JSX_FONT_RE = re.compile(rf"\bfontSize\s*:\s*(['\"`]?){_NUM}(px|rem|em)?\1")
CDN_HOSTS = (
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "cdn.jsdelivr.net",
    "unpkg.com",
    "cdnjs.cloudflare.com",
)
_REMOTE = r"((?:https?:)?//[^\s'\"()<>]+)"
REMOTE_ASSET_RES = (
    re.compile(rf"url\(\s*['\"]?{_REMOTE}", re.I),
    re.compile(rf"@import\s+(?:url\(\s*)?['\"]?{_REMOTE}", re.I),
    re.compile(rf"<link\b[^>]*?\bhref\s*=\s*['\"]?{_REMOTE}", re.I | re.S),
    re.compile(rf"<script\b[^>]*?\bsrc\s*=\s*['\"]?{_REMOTE}", re.I | re.S),
)
LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
PORTAL_CHARSET_RE = re.compile(r"@charset\s+(['\"])[^'\"\n]+\1", re.I)
PORTAL_IMPORT_RE = re.compile(r"@import\s+(?:url\(\s*)?(['\"])\./tokens\.css\1\s*\)?", re.I)
CSS_COMMENT_RE = re.compile(r"/\*.*?\*/", re.S)


def _has_portal_tokens_import(css: str) -> bool:
    """Return True iff the CSS preamble has an active top-level `@import "./tokens.css";`."""
    i, n = 0, len(css)
    buf: list[str] = []
    statements: list[str] = []
    quote: str | None = None
    paren_depth = 0
    while i < n:
        ch = css[i]
        if quote is not None:
            buf.append(ch)
            if ch == "\\" and i + 1 < n:
                i += 1
                buf.append(css[i])
            elif ch == quote:
                quote = None
            i += 1
            continue
        if ch == "\\" and i + 1 < n:
            buf.append(ch)
            i += 1
            buf.append(css[i])
            i += 1
            continue
        if ch == "/" and i + 1 < n and css[i + 1] == "*":
            end = css.find("*/", i + 2)
            if end == -1:
                break
            # Preserve token separation: `@im/**/port` is two tokens, never `@import`.
            buf.append(" ")
            i = end + 2
            continue
        if ch in ("'", '"'):
            quote = ch
            buf.append(ch)
        elif ch == "(":
            paren_depth += 1
            buf.append(ch)
        elif ch == ")":
            paren_depth = max(0, paren_depth - 1)
            buf.append(ch)
        elif ch == "{" and paren_depth == 0:
            break
        elif ch == ";" and paren_depth == 0:
            stmt = "".join(buf).strip()
            buf.clear()
            if stmt:
                statements.append(stmt)
        else:
            buf.append(ch)
        i += 1
    for stmt in statements:
        if PORTAL_CHARSET_RE.fullmatch(stmt):
            continue
        if not re.match(r"@import\b", stmt, re.I):
            return False
        if PORTAL_IMPORT_RE.fullmatch(stmt):
            return True
    return False


@dataclass(frozen=True, order=True)
class Violation:
    path: str
    line: int
    rule: str
    message: str

    def __str__(self) -> str:
        return f"{self.path}:{self.line}: [{self.rule}] {self.message}"


def _excluded(relative: Path) -> bool:
    return (
        relative in EXCLUDED_FILES
        or relative.name in EXCLUDED_NAMES
        or any(part in EXCLUDED_DIRS for part in relative.parts[:-1])
    )


def _symlink_ancestor(root: Path, rel: Path) -> Path | None:
    """Return the first symlink component along ``root / rel``, or None if every segment is real."""
    current = root
    for part in rel.parts:
        current = current / part
        if current.is_symlink():
            return current.relative_to(root)
    return None


def walk_sources(root: Path) -> tuple[list[Path], list[Violation]]:
    """Source files to scan plus fail-closed violations for missing paths, wrong types and symlinks.

    Symlinks are never followed or skipped silently: each one along a required path or anywhere
    inside the scanned tree is a violation, regardless of filename or excluded-directory name.
    """
    root = Path(root)
    files: list[Path] = []
    problems: list[Violation] = []
    valid_required: set[Path] = set()
    for required, expect_dir in ((DASHBOARD_SRC, True), (DASHBOARD_HTML, False), (PORTAL_CSS, False)):
        link = _symlink_ancestor(root, required)
        if link is not None:
            problems.append(Violation(link.as_posix(), 1, "symlink", "required path or ancestor is a symlink"))
            continue
        path = root / required
        if not path.exists():
            problems.append(Violation(required.as_posix(), 1, "missing-source", "required path is missing"))
        elif expect_dir and not path.is_dir():
            problems.append(Violation(required.as_posix(), 1, "missing-source", "expected a directory"))
        elif not expect_dir and not path.is_file():
            problems.append(Violation(required.as_posix(), 1, "missing-source", "expected a regular file"))
        else:
            valid_required.add(required)
    base = root / DASHBOARD_SRC
    if DASHBOARD_SRC in valid_required:
        for current, dirnames, filenames in os.walk(base, followlinks=False):
            here = Path(current)
            for name in sorted(dirnames):
                path = here / name
                if path.is_symlink():
                    rel = path.relative_to(root).as_posix()
                    problems.append(Violation(rel, 1, "symlink", "symlinked directory in the scanned tree"))
            dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDED_DIRS and not (here / d).is_symlink())
            for name in sorted(filenames):
                path = here / name
                if path.is_symlink():
                    rel = path.relative_to(root).as_posix()
                    problems.append(Violation(rel, 1, "symlink", "symlinked file in the scanned tree"))
                    continue
                relative = path.relative_to(base)
                if path.suffix not in SOURCE_SUFFIXES or _excluded(relative):
                    continue
                files.append(path)
    for single in (DASHBOARD_HTML, PORTAL_CSS):
        if single in valid_required:
            files.append(root / single)
    for optional in PORTAL_OPTIONAL:
        link = _symlink_ancestor(root, optional)
        if link is not None:
            problems.append(Violation(link.as_posix(), 1, "symlink", "portal path or ancestor is a symlink"))
        elif (root / optional).exists():
            if (root / optional).is_file():
                files.append(root / optional)
            else:
                problems.append(Violation(optional.as_posix(), 1, "missing-source", "expected a regular file"))
    return sorted(files), problems


def dashboard_files(root: Path) -> list[Path]:
    """Every scanned source file (dashboard src, dashboard index.html, portal.css)."""
    return walk_sources(root)[0]


def _too_small(value: str, unit: str | None) -> bool:
    size = float(value)
    return size < 12 if unit in (None, "", "px") else size < 0.75


def scan_text(text: str, display: str) -> list[Violation]:
    """Return every violation of rules 1–4 in ``text`` (multi-line declarations included)."""
    found: list[Violation] = []
    starts = [0] + [i + 1 for i, ch in enumerate(text) if ch == "\n"]

    def add(offset: int, rule: str, message: str) -> None:
        found.append(Violation(display, bisect_right(starts, offset), rule, message))

    # Utility classes also count in CSS (`@apply bg-slate-900`, `@apply text-[10px]`).
    for match in RAW_PALETTE_RE.finditer(text):
        add(match.start(), "raw-palette", f"raw Tailwind palette class '{match.group(0)}'; use an ODS semantic token")
    for match in SMALL_TEXT_CLASS_RE.finditer(text):
        if _too_small(match.group(1), match.group(2)):
            add(match.start(), "small-font", f"font size class '{match.group(0)}' is below the 12px caption floor")
    for match in HEX_RE.finditer(text):
        line_start = starts[bisect_right(starts, match.start()) - 1]
        if FRAGMENT_PREFIX_RE.search(text[line_start : match.start()]):
            continue
        add(match.start(), "raw-hex", f"raw hex colour '{match.group(0)}'; use a var(--…) design token")
    for decl in FONT_DECL_RE.finditer(text):
        sizes = SIZE_RE.findall(decl.group(1))
        # `font-size: X` uses its value; the `font:` shorthand's first length is the size.
        if sizes and _too_small(*sizes[0]):
            snippet = " ".join(decl.group(0).split())
            add(decl.start(), "small-font", f"'{snippet}' is below the 12px caption floor")
    for match in JSX_FONT_RE.finditer(text):
        if _too_small(match.group(2), match.group(3)):
            add(match.start(), "small-font", f"inline '{match.group(0)}' is below the 12px caption floor")
    lowered = text.lower()
    for host in CDN_HOSTS:
        for match in re.finditer(re.escape(host), lowered):
            add(match.start(), "cdn-asset", f"external CDN host '{host}'; self-host assets (CSP 'self')")
    # Replace /* ... */ comments with spaces (preserving newlines) so `@import /* x */ url(...)` is caught.
    decommented = CSS_COMMENT_RE.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), text)
    for corpus in (text, decommented):
        for pattern in REMOTE_ASSET_RES:
            for match in pattern.finditer(corpus):
                url = match.group(1)
                host = (urlsplit(url if "://" in url else f"http:{url}").hostname or "").lower()
                if host not in LOOPBACK_HOSTS:
                    add(match.start(1), "cdn-asset", f"remote asset URL '{url}'; self-host assets (CSP 'self')")
    return found


def check(root: Path) -> list[Violation]:
    root = Path(root)
    files, violations = walk_sources(root)
    base = root / DASHBOARD_SRC
    for path in files:
        display = path.relative_to(root).as_posix()
        text = path.read_text(encoding="utf-8")
        violations += scan_text(text, display)
        if path.is_relative_to(base) and path.suffix in {".ts", ".tsx"}:
            if path.relative_to(base).parts[0] in LINE_LIMIT_DIRS:
                count = len(text.splitlines())
                if count > LINE_LIMIT:
                    message = f"{count} lines exceeds the {LINE_LIMIT}-line limit"
                    violations.append(Violation(display, count, "line-count", message))

    portal = root / PORTAL_CSS
    if portal in files:
        if not _has_portal_tokens_import(portal.read_text(encoding="utf-8")):
            message = 'portal.css must @import "./tokens.css" (shared ODS tokens)'
            violations.append(Violation(PORTAL_CSS.as_posix(), 1, "portal-import", message))
    return sorted(set(violations))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=REPO_ROOT, help="repository root to lint")
    args = parser.parse_args(argv)
    if not args.root.is_dir():
        print(f"error: --root {args.root} is not a directory", file=sys.stderr)
        return 2
    violations = check(args.root)
    for violation in violations:
        print(violation, file=sys.stderr)
    scanned = len(dashboard_files(args.root))
    if violations:
        print(f"ODS token lint: {len(violations)} violation(s) in {scanned} file(s)", file=sys.stderr)
        return 1
    print(f"ODS token lint: 0 violations in {scanned} file(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
