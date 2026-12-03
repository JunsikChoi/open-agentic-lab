"""Tests for the stdlib-only ODS governance linter (scripts/check_design_tokens.py) and portal tokens."""

from __future__ import annotations

import contextlib
import hashlib
import io
import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from apps.portal.build import build

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "check_design_tokens.py"
SRC = Path("apps/dashboard/web/src")
CLEAN_PORTAL = '@import "./tokens.css";\nbody { color: var(--portal-ink); font-size: .75rem }\n'


def _load_module():
    spec = importlib.util.spec_from_file_location("check_design_tokens", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["check_design_tokens"] = module
    spec.loader.exec_module(module)
    return module


lint = _load_module()


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False, cwd=ROOT
    )


class RepositoryTestCase(unittest.TestCase):
    def test_real_repository_is_clean(self) -> None:
        result = _run()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("0 violations", result.stdout)

    def test_portal_build_ships_tokens_and_stylesheet_byte_for_byte(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp) / "site"
            build(site)
            for name in ("tokens.css", "portal.css"):
                built = hashlib.sha256((site / name).read_bytes()).hexdigest()
                source = hashlib.sha256((ROOT / "apps" / "portal" / name).read_bytes()).hexdigest()
                self.assertEqual(built, source, name)
        portal = (ROOT / "apps" / "portal" / "portal.css").read_text(encoding="utf-8")
        self.assertTrue(portal.startswith('@import "./tokens.css";'))
        for craft in ("word-break: keep-all", "min-height: 2.75rem", ":focus-visible",
                      "--portal-font-serif-ko", "--portal-font-serif-en", "color-mix(in srgb"):
            self.assertIn(craft, portal)


class FixtureTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.write("apps/portal/portal.css", CLEAN_PORTAL)
        self.write(f"{SRC}/components/Clean.tsx", 'export const A = () => <a href="#main-content" />\n')

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def write(self, relative: str, text: str) -> Path:
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def run_lint(self) -> subprocess.CompletedProcess[str]:
        return _run("--root", str(self.root))

    def assert_violation(self, relative: str, line: int, rule: str) -> str:
        result = self.run_lint()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn(f"{relative}:{line}: [{rule}]", result.stderr)
        return result.stderr

    def test_clean_fixture_passes(self) -> None:
        result = self.run_lint()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("0 violations in 2 file(s)", result.stdout)

    def test_raw_tailwind_palette_classes(self) -> None:
        rel = f"{SRC}/pages/Bad.tsx"
        self.write(rel, "\n".join([
            "const ok = 'bg-[var(--bg-canvas)] text-fg-primary'",
            "const a = 'p-2 bg-slate-900'",
            "const b = `dark:text-blue-400/80 hover:border-rose-50`",
            "const c = 'text-white ring-black'",
            "const d = 'dark:bg-[#0f172a]'",
            "const e = 'from-emerald-950 via-sky-100 to-zinc-300'",
        ]) + "\n")
        err = self.assert_violation(rel, 2, "raw-palette")
        for line in (3, 4, 5, 6):
            self.assertIn(f"{rel}:{line}: [raw-palette]", err)
        self.assertNotIn(f"{rel}:1:", err)
        self.assertEqual(sum(f"{rel}:3: [raw-palette]" in row for row in err.splitlines()), 2)

    def test_raw_hex_colours_are_caught(self) -> None:
        rel = f"{SRC}/components/Hex.tsx"
        self.write(rel, "const a = '#fff'\nconst b = { color: '#0f172a' }\nconst c = 'fill=\"#B8431B\"'\n"
                        "const d = '#ABCDEF80'\n")
        err = self.assert_violation(rel, 1, "raw-hex")
        for line in (2, 3, 4):
            self.assertIn(f"{rel}:{line}: [raw-hex]", err)

    def test_css_apply_and_router_objects_are_not_exempt(self) -> None:
        css = f"{SRC}/index.css"
        self.write(css, ".a { @apply bg-slate-900 text-[10px]; }\n.b { color: var(--fg-primary) }\n")
        err = self.assert_violation(css, 1, "raw-palette")
        self.assertIn(f"{css}:1: [small-font]", err)
        self.assertNotIn(f"{css}:2:", err)
        rel = f"{SRC}/components/Route.tsx"
        self.write(rel, "const r = { to: '#fff' }\n")
        self.assert_violation(rel, 1, "raw-hex")

    def test_non_colour_fragments_do_not_false_positive(self) -> None:
        rel = f"{SRC}/components/Anchors.tsx"
        self.write(rel, "\n".join([
            '<a href="#main-content">Skip</a>',
            "page.locator('#cfg-max-proj'); page.locator('#cd-actor')",
            "const label = `#1 · claim-2`; const n = '#12'",
            '<path fill="url(#fade)" /><a href="#add">add</a><use xlink:href="#bad" />',
            "const z = '&#8203;'; document.getElementById('#face')",
            "const id = '#feed-items'; const k = 'abc#def'",
        ]) + "\n")
        result = self.run_lint()
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_sub_12px_font_sizes(self) -> None:
        rel = f"{SRC}/components/Tiny.tsx"
        self.write(rel, "const a = 'text-[10px]'\nconst b = 'text-[0.65rem]'\nconst ok = 'text-[12px] text-[0.75rem]'\n"
                        "const c = 'sm:text-[11px]'\n")
        err = self.assert_violation(rel, 1, "small-font")
        self.assertIn(f"{rel}:2: [small-font]", err)
        self.assertIn(f"{rel}:4: [small-font]", err)
        self.assertNotIn(f"{rel}:3:", err)
        css = f"{SRC}/index.css"
        self.write(css, ".a { font-size: 12px }\n.b { font-size: 11.5px }\n.c { font: 600 .6rem/1 serif }\n"
                        ".d { font-size: 110px }\n")
        err = self.assert_violation(css, 2, "small-font")
        self.assertIn(f"{css}:3: [small-font]", err)
        self.assertNotIn(f"{css}:1:", err)
        self.assertNotIn(f"{css}:4:", err)

    def test_external_cdn_urls(self) -> None:
        rel = f"{SRC}/main.tsx"
        self.write(rel, "import './a'\nconst f = 'https://fonts.googleapis.com/css2?family=Inter'\n")
        self.assert_violation(rel, 2, "cdn-asset")
        self.write("apps/portal/portal.css", CLEAN_PORTAL + "@import url(https://cdn.jsdelivr.net/x.css);\n")
        self.assert_violation("apps/portal/portal.css", 3, "cdn-asset")

    def test_component_line_limit(self) -> None:
        rel = f"{SRC}/design-system/Huge.tsx"
        self.write(rel, "export const x = 1\n" * 401)
        self.write(f"{SRC}/pages/Edge.tsx", "export const y = 1\n" * 400)
        self.write(f"{SRC}/api.ts", "export const z = 1\n" * 900)  # outside the governed directories
        err = self.assert_violation(rel, 401, "line-count")
        self.assertNotIn("Edge.tsx", err)
        self.assertNotIn("api.ts", err)

    def test_portal_must_import_tokens_and_avoid_hex(self) -> None:
        self.write("apps/portal/portal.css", "body { color: #183d32 }\n")
        err = self.assert_violation("apps/portal/portal.css", 1, "portal-import")
        self.assertIn("apps/portal/portal.css:1: [raw-hex]", err)

    def test_generated_and_test_files_are_excluded(self) -> None:
        self.write(f"{SRC}/styles/tokens.css", ":root { --x: #FAF8F5 }\n")
        self.write(f"{SRC}/styles/fonts.css", "@font-face { src: url(https://fonts.gstatic.com/a) }\n")
        self.write(f"{SRC}/components/__tests__/X.test.tsx", "const c = 'bg-slate-900 #fff'\n")
        self.write(f"{SRC}/test/setup.ts", "const c = 'text-[9px]'\n")
        self.write(f"{SRC}/vite-env.d.ts", "// #ffffff\n")
        result = self.run_lint()
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_in_process_api_reports_sorted_violations(self) -> None:
        self.write(f"{SRC}/components/B.tsx", "const b = 'bg-red-500'\n")
        self.write(f"{SRC}/components/A.tsx", "const a = '#123456'\n")
        found = lint.check(self.root)
        self.assertEqual([(v.path.rsplit("/", 1)[-1], v.rule) for v in found],
                         [("A.tsx", "raw-hex"), ("B.tsx", "raw-palette")])
        with contextlib.redirect_stderr(io.StringIO()) as err:
            self.assertEqual(lint.main(["--root", str(self.root / "missing")]), 2)
        self.assertIn("is not a directory", err.getvalue())


if __name__ == "__main__":
    unittest.main()
