#!/usr/bin/env python3
"""Static ODS v1.0 design-token governance linter (Python 3.11 standard library only).

Scans the React dashboard source (``apps/dashboard/web/src/``) and the public portal stylesheet
(``apps/portal/portal.css``) for the DESIGN.md rules that can be checked without a browser:

1. ``raw-palette``  — raw Tailwind palette utilities (``bg-slate-900``, ``text-white``,
   ``dark:bg-[#0f172a]``) instead of ODS semantic tokens;
2. ``raw-hex``      — raw hex colour literals (``#fff``, ``#B8431B``) outside generated token files;
3. ``small-font``   — rendered font sizes below the 12px ``caption`` floor;
4. ``cdn-asset``    — references to external CDN font/script hosts (offline sovereignty);
5. ``line-count``   — component/page/design-system modules longer than 400 lines;
6. ``portal-import``— ``apps/portal/portal.css`` must ``@import "./tokens.css"``.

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
import re
import sys
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DASHBOARD_SRC = Path("apps/dashboard/web/src")
PORTAL_CSS = Path("apps/portal/portal.css")
SOURCE_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".css"}
EXCLUDED_FILES = {Path("styles/tokens.css"), Path("styles/fonts.css")}
EXCLUDED_NAMES = {"vite-env.d.ts"}
EXCLUDED_DIRS = {"__tests__", "test", "node_modules"}
LINE_LIMIT = 400
LINE_LIMIT_DIRS = ("components", "pages", "design-system")

_PALETTE = (
    "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue"
    "|indigo|violet|purple|fuchsia|pink|rose"
)
_UTILITY = "bg|text|border|ring|fill|stroke|from|to|via|divide|outline|accent|shadow|decoration|caret|placeholder"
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
SMALL_TEXT_CLASS_RE = re.compile(
    _CLASS_START
    + r"text-\[(?:(?:[0-9]|1[01])(?:\.\d+)?px|0?\.(?:[0-6]\d*|7[0-4]\d*)rem|0?\.(?:[0-6]\d*|7[0-4]\d*)em)\]"
)
FONT_DECL_RE = re.compile(r"\bfont(?:-size)?\s*:\s*([^;}]*)")
SIZE_RE = re.compile(r"(?<![\w.-])(\d*\.?\d+)(px|rem|em)(?![\w-])")
CDN_HOSTS = (
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "cdn.jsdelivr.net",
    "unpkg.com",
    "cdnjs.cloudflare.com",
)
PORTAL_IMPORT_RE = re.compile(r"@import\s+(?:url\(\s*)?['\"]\./tokens\.css['\"]")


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


def dashboard_files(root: Path) -> list[Path]:
    base = root / DASHBOARD_SRC
    if not base.is_dir():
        return []
    return sorted(
        p
        for p in base.rglob("*")
        if p.is_file() and p.suffix in SOURCE_SUFFIXES and not _excluded(p.relative_to(base))
    )


def _too_small(value: str, unit: str) -> bool:
    size = float(value)
    return size < 12 if unit == "px" else size < 0.75


def scan_text(text: str, display: str) -> list[Violation]:
    """Return every per-line violation of rules 1–4 in ``text``."""
    found: list[Violation] = []
    for number, line in enumerate(text.splitlines(), start=1):
        def add(rule: str, message: str, _n: int = number) -> None:
            found.append(Violation(display, _n, rule, message))

        # Utility classes also count in CSS (`@apply bg-slate-900`, `@apply text-[10px]`).
        for match in RAW_PALETTE_RE.finditer(line):
            add("raw-palette", f"raw Tailwind palette class '{match.group(0)}'; use an ODS semantic token")
        for match in SMALL_TEXT_CLASS_RE.finditer(line):
            add("small-font", f"font size class '{match.group(0)}' is below the 12px caption floor")
        for match in HEX_RE.finditer(line):
            if FRAGMENT_PREFIX_RE.search(line[: match.start()]):
                continue
            add("raw-hex", f"raw hex colour '{match.group(0)}'; use a var(--…) design token")
        for decl in FONT_DECL_RE.finditer(line):
            sizes = SIZE_RE.findall(decl.group(1))
            # `font-size: X` uses its value; the `font:` shorthand's first length is the size.
            if sizes and _too_small(*sizes[0]):
                add("small-font", f"'{decl.group(0).strip()}' is below the 12px caption floor")
        lowered = line.lower()
        for host in CDN_HOSTS:
            if host in lowered:
                add("cdn-asset", f"external CDN host '{host}'; self-host assets (CSP 'self')")
    return found


def check(root: Path) -> list[Violation]:
    root = Path(root)
    violations: list[Violation] = []
    base = root / DASHBOARD_SRC
    for path in dashboard_files(root):
        display = path.relative_to(root).as_posix()
        text = path.read_text(encoding="utf-8")
        violations += scan_text(text, display)
        relative = path.relative_to(base)
        if path.suffix in {".ts", ".tsx"} and relative.parts[0] in LINE_LIMIT_DIRS:
            count = len(text.splitlines())
            if count > LINE_LIMIT:
                violations.append(
                    Violation(display, count, "line-count", f"{count} lines exceeds the {LINE_LIMIT}-line limit")
                )

    portal = root / PORTAL_CSS
    display = PORTAL_CSS.as_posix()
    if not portal.is_file():
        violations.append(Violation(display, 1, "portal-import", "portal stylesheet is missing"))
    else:
        text = portal.read_text(encoding="utf-8")
        if not PORTAL_IMPORT_RE.search(text):
            violations.append(
                Violation(display, 1, "portal-import", 'portal.css must @import "./tokens.css" (shared ODS tokens)')
            )
        violations += scan_text(text, display)
    return sorted(violations)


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
    scanned = len(dashboard_files(args.root)) + int((args.root / PORTAL_CSS).is_file())
    if violations:
        print(f"ODS token lint: {len(violations)} violation(s) in {scanned} file(s)", file=sys.stderr)
        return 1
    print(f"ODS token lint: 0 violations in {scanned} file(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
