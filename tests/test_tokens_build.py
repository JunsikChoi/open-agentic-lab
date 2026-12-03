"""Tests for the stdlib-only ODS token generator (scripts/build_tokens.py)."""

from __future__ import annotations

import copy
import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "build_tokens.py"


def _load_module():
    spec = importlib.util.spec_from_file_location("build_tokens", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["build_tokens"] = module
    spec.loader.exec_module(module)
    return module


bt = _load_module()


def _repo_tokens() -> dict:
    """A mutable deep copy of the repository token document."""
    real = json.loads((ROOT / "design" / "tokens.json").read_text(encoding="utf-8"))
    return copy.deepcopy(real)


class TokenBuildTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def write_tokens(self, doc: dict) -> Path:
        path = self.tmp / "tokens.json"
        path.write_text(json.dumps(doc), encoding="utf-8")
        return path

    def run_build(self, doc_path: Path, root: Path, check: bool) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        code = bt.build(doc_path, root, check, stream=out, err=err)
        return code, out.getvalue(), err.getvalue()


class ReferenceResolutionTests(TokenBuildTestCase):
    def test_resolves_nested_and_embedded_references(self) -> None:
        doc = {
            "primitive": {"color": {"a": "#112233", "b": "{primitive.color.a}"}},
            "alias": "{primitive.color.b}",
            "shadow": "0 1px 0 {primitive.color.b}",
        }
        self.assertEqual(bt.resolve_value(doc, doc["alias"]), "#112233")
        self.assertEqual(bt.resolve_value(doc, doc["shadow"]), "0 1px 0 #112233")
        self.assertEqual(bt.resolve_value(doc, 650), 650)

    def test_missing_reference_fails_closed(self) -> None:
        doc = {"primitive": {"color": {"a": "{primitive.color.nope}"}}}
        with self.assertRaisesRegex(bt.TokenError, r"unresolved token reference \{primitive\.color\.nope\}"):
            bt.resolve_value(doc, doc["primitive"]["color"]["a"])

    def test_reference_cycle_is_detected(self) -> None:
        doc = {"x": {"a": "{x.b}", "b": "{x.c}", "c": "{x.a}"}}
        with self.assertRaisesRegex(bt.TokenError, r"cycle: x\.b -> x\.c -> x\.a -> x\.b"):
            bt.resolve_value(doc, doc["x"]["a"])

    def test_self_reference_is_a_cycle(self) -> None:
        doc = {"x": {"a": "{x.a}"}}
        with self.assertRaisesRegex(bt.TokenError, "cycle"):
            bt.resolve_value(doc, doc["x"]["a"])

    def test_reference_to_group_is_rejected(self) -> None:
        doc = {"primitive": {"color": {"a": "#fff"}}, "alias": "{primitive.color}"}
        with self.assertRaisesRegex(bt.TokenError, "group"):
            bt.resolve_value(doc, doc["alias"])

    def test_load_tokens_rejects_cycles_in_real_document(self) -> None:
        doc = _repo_tokens()
        doc["semantic"]["light"]["fg-primary"] = "{semantic.dark.fg-primary}"
        doc["semantic"]["dark"]["fg-primary"] = "{semantic.light.fg-primary}"
        code, _, err = self.run_build(self.write_tokens(doc), self.tmp, check=False)
        self.assertEqual(code, 2)
        self.assertIn("cycle", err)
        self.assertFalse((self.tmp / bt.DASHBOARD_CSS).exists())

    def test_unsafe_css_value_is_rejected(self) -> None:
        doc = _repo_tokens()
        doc["semantic"]["light"]["shadow-card"] = "none; } body { display: none"
        code, _, err = self.run_build(self.write_tokens(doc), self.tmp, check=False)
        self.assertEqual(code, 2)
        self.assertIn("unsafe characters", err)

    def test_unsafe_header_metadata_is_rejected(self) -> None:
        doc = _repo_tokens()
        doc["version"] = "1.0 */ html::after /*"
        code, _, err = self.run_build(self.write_tokens(doc), self.tmp, check=False)
        self.assertEqual(code, 2)
        self.assertIn("top-level 'version'", err)

    def test_mismatched_light_and_dark_sets_are_rejected(self) -> None:
        doc = _repo_tokens()
        del doc["semantic"]["dark"]["viz-grid"]
        code, _, err = self.run_build(self.write_tokens(doc), self.tmp, check=False)
        self.assertEqual(code, 2)
        self.assertIn("viz-grid", err)


class ContrastTests(TokenBuildTestCase):
    def test_known_ratios(self) -> None:
        self.assertAlmostEqual(bt.contrast_ratio("#000000", "#FFFFFF"), 21.0, places=6)
        self.assertAlmostEqual(bt.contrast_ratio("#FFF", "#FFFFFF"), 1.0, places=6)
        # #767676 on white is the classic 4.54:1 AA boundary colour.
        self.assertAlmostEqual(bt.contrast_ratio("#767676", "#FFFFFF"), 4.54, places=2)

    def test_non_hex_contract_colour_fails_closed(self) -> None:
        with self.assertRaisesRegex(bt.TokenError, "opaque"):
            bt.relative_luminance("rgba(0, 0, 0, 0.5)")

    def test_repo_tokens_pass_every_contract_in_both_modes(self) -> None:
        results = bt.check_contrast(bt.load_tokens(bt.DEFAULT_TOKENS))
        tokens = json.loads(bt.DEFAULT_TOKENS.read_text(encoding="utf-8"))
        self.assertEqual(len(results), 2 * len(tokens["contrast_contracts"]))
        self.assertEqual({r.mode for r in results}, {"light", "dark"})
        self.assertEqual([r.describe() for r in results if not r.passed], [])

    def test_failing_contract_is_refused_with_exact_pair(self) -> None:
        doc = _repo_tokens()
        doc["semantic"]["dark"]["fg-muted"] = "#38332D"  # dark-on-dark, far below 4.5:1
        code, _, err = self.run_build(self.write_tokens(doc), self.tmp, check=False)
        self.assertEqual(code, 1)
        self.assertIn("[dark] fg-muted (#38332D) on bg-surface-1 (#161412)", err)
        self.assertIn("required 4.50:1 (AA muted)", err)
        self.assertNotIn("[light] fg-muted", err)
        self.assertFalse((self.tmp / bt.DASHBOARD_CSS).exists())

    def test_contract_referencing_unknown_token_fails(self) -> None:
        doc = _repo_tokens()
        doc["contrast_contracts"].append({"fg": "fg-ghost", "bg": "bg-canvas", "min_ratio": 4.5})
        code, _, err = self.run_build(self.write_tokens(doc), self.tmp, check=False)
        self.assertEqual(code, 2)
        self.assertIn("unknown token 'fg-ghost'", err)

    def test_invalid_contrast_thresholds_are_refused(self) -> None:
        for bad in (False, True, 0, 0.5, -4.5, 21.5, 10**309, "4.5", None):
            with self.subTest(min_ratio=bad):
                doc = _repo_tokens()
                doc["semantic"]["light"]["fg-primary"] = doc["semantic"]["light"]["bg-canvas"]
                doc["contrast_contracts"][0]["min_ratio"] = bad
                code, _, err = self.run_build(self.write_tokens(doc), self.tmp, check=False)
                self.assertEqual(code, 2, err)
                self.assertIn("min_ratio", err)
                self.assertFalse((self.tmp / bt.DASHBOARD_CSS).exists())


class GenerationAndCheckTests(TokenBuildTestCase):
    def test_output_is_deterministic(self) -> None:
        tokens = bt.load_tokens(bt.DEFAULT_TOKENS)
        self.assertEqual(bt.render_outputs(tokens), bt.render_outputs(bt.load_tokens(bt.DEFAULT_TOKENS)))

    def test_write_then_check_round_trip_and_drift_detection(self) -> None:
        tokens_path = self.write_tokens(_repo_tokens())
        code, _, err = self.run_build(tokens_path, self.tmp, check=True)
        self.assertEqual(code, 1, err)
        self.assertIn("DRIFT apps/dashboard/web/src/styles/tokens.css", err)
        self.assertIn("DRIFT apps/portal/tokens.css", err)

        code, out, _ = self.run_build(tokens_path, self.tmp, check=False)
        self.assertEqual(code, 0)
        self.assertIn("wrote apps/portal/tokens.css", out)
        code, out, err = self.run_build(tokens_path, self.tmp, check=True)
        self.assertEqual(code, 0, err)
        self.assertIn("up to date", out)

        target = self.tmp / bt.PORTAL_CSS
        target.write_text(target.read_text(encoding="utf-8") + "/* hand edit */\n", encoding="utf-8")
        code, _, err = self.run_build(tokens_path, self.tmp, check=True)
        self.assertEqual(code, 1)
        self.assertIn("DRIFT apps/portal/tokens.css", err)
        self.assertNotIn("DRIFT apps/dashboard", err)

    def test_crlf_line_endings_do_not_cause_false_drift(self) -> None:
        tokens_path = self.write_tokens(_repo_tokens())
        self.assertEqual(self.run_build(tokens_path, self.tmp, check=False)[0], 0)
        for rel in (bt.DASHBOARD_CSS, bt.PORTAL_CSS):
            target = self.tmp / rel
            target.write_bytes(target.read_bytes().replace(b"\n", b"\r\n"))
        code, out, err = self.run_build(tokens_path, self.tmp, check=True)
        self.assertEqual(code, 0, err)
        self.assertIn("up to date", out)

    def test_token_change_is_reported_as_drift(self) -> None:
        doc = _repo_tokens()
        tokens_path = self.write_tokens(doc)
        self.assertEqual(self.run_build(tokens_path, self.tmp, check=False)[0], 0)
        doc["primitive"]["radius"]["md"] = "10px"
        tokens_path = self.write_tokens(doc)
        code, _, err = self.run_build(tokens_path, self.tmp, check=True)
        self.assertEqual(code, 1)
        self.assertIn("DRIFT apps/dashboard/web/src/styles/tokens.css", err)
        self.assertIn("DRIFT apps/portal/tokens.css", err)

    def test_dashboard_css_contract(self) -> None:
        css = bt.render_dashboard_css(bt.load_tokens(bt.DEFAULT_TOKENS))
        self.assertIn("  :root {\n", css)
        self.assertIn("  html.dark {\n", css)
        self.assertIn("@theme inline {\n", css)
        self.assertIn("  --color-canvas: var(--bg-canvas);\n", css)
        self.assertIn("  --color-on-accent: var(--fg-on-accent);\n", css)
        self.assertIn("  --color-accent: var(--intent-accent-solid);\n", css)
        self.assertIn("  --color-accent-hover: var(--intent-accent-solid-hover);\n", css)
        self.assertIn("  --color-border-default: var(--border-default);\n", css)
        self.assertNotIn("--portal-", css)
        self.assertNotRegex(css, r"--radius-[a-z0-9]+:")
        for step in bt.TYPE_CLASSES:
            self.assertIn(f".ods-{step} {{", css)
        self.assertIn(".ods-demo-hatch {", css)
        self.assertTrue(css.endswith("}\n"))
        self.assertFalse(any(line != line.rstrip() for line in css.splitlines()))

    def test_portal_css_contract(self) -> None:
        css = bt.render_portal_css(bt.load_tokens(bt.DEFAULT_TOKENS))
        for name in ("paper", "ink", "secondary", "rule", "cover", "cream", "highlight"):
            self.assertIn(f"--portal-{name}:", css)
        self.assertIn("--portal-font-serif-ko:", css)
        self.assertIn("--portal-radius-md: 8px;", css)
        self.assertIn("--portal-space-4: 16px;", css)
        self.assertIn("@media (prefers-color-scheme: dark)", css)

    def test_repo_generated_files_pass_check_via_cli(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(SCRIPT), "--check"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("contrast checks passed", proc.stdout)
        self.assertIn("2 generated files are up to date", proc.stdout)


if __name__ == "__main__":
    unittest.main()
