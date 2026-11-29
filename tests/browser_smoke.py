"""Comprehensive real-Chromium E2E verification for the React dashboard.

Run with: python3 -m tests.browser_smoke
Honors PLAYWRIGHT_BROWSERS_PATH when set; otherwise uses Playwright's default browser path.
Always uses an isolated TemporaryDirectory() and ephemeral loopback port 0 (never port 8766).
"""
from __future__ import annotations

from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from apps.api.server import LabHandler
from packages.research_core import workflow
from packages.research_core.store import Store


def _assert_no_overflow(page, label: str) -> None:
    metrics = page.evaluate(
        "() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth })"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"], (
        f"Horizontal overflow at {label}: scrollWidth={metrics['scrollWidth']} > innerWidth={metrics['innerWidth']}"
    )


def _set_lang(page, lang: str) -> None:
    label = "한국어" if lang == "ko" else "EN"
    page.get_by_role("button", name=label, exact=True).click()


def check() -> None:
    from playwright.sync_api import expect, sync_playwright

    with TemporaryDirectory() as private:
        store = Store(Path(private))
        seed_project = store.create_project(
            title="Repeatability baseline study",
            domain="hydrology",
            question="What changes with a held-out basin?",
            actor="fixture operator",
            request_id="browser-seed-create",
        )
        # Seed an outstanding unpriced provider reservation on seed_project to verify
        # truthful "Unknown" / "미확인" cost display (never fabricated as $0).
        store.mutate(
            seed_project["id"],
            seed_project["revision"],
            "browser-seed-reservation",
            "provider_reservation",
            {"role": "methodologist"},
            lambda project, records: (
                {},
                [
                    {
                        "kind": "provider_reservation",
                        "payload": {
                            "role": "methodologist",
                            "provider": "local_llama",
                            "model": "local-unpriced-model",
                            "status": "reserved",
                            "request_id": "smoke-unpriced-req-1",
                            "inputs": [],
                            "actor": "fixture operator",
                        },
                    }
                ],
            ),
        )

        with ThreadingHTTPServer(
            ("127.0.0.1", 0),
            partial(LabHandler, store=store, csrf_token="smoke-token"),
        ) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            root = f"http://127.0.0.1:{server.server_port}"
            console_errors: list[str] = []
            page_errors: list[str] = []
            expecting_conflict_status = False
            try:
                with sync_playwright() as playwright:
                    with playwright.chromium.launch() as browser:
                        context = browser.new_context()
                        page = context.new_page()

                        def _on_console(msg) -> None:
                            if msg.type != "error":
                                return
                            if expecting_conflict_status and "409" in msg.text:
                                return
                            console_errors.append(msg.text)

                        page.on("console", _on_console)
                        page.on("pageerror", lambda err: page_errors.append(str(err)))

                        # ------------------------------------------------------------------
                        # 1. Responsive 4-viewport check (360, 768, 1024, 1440) + KO/EN + Theme
                        # ------------------------------------------------------------------
                        for width in (360, 768, 1024, 1440):
                            page.set_viewport_size({"width": width, "height": 860})
                            page.goto(f"{root}/?lang=ko")
                            _set_lang(page, "ko")
                            expect(page.get_by_role("heading", name="연구 작업공간")).to_be_visible()
                            _assert_no_overflow(page, f"ko / @ {width}px")

                            # Toggle dark mode and verify class + zero overflow
                            initial_dark = page.evaluate(
                                "() => document.documentElement.classList.contains('dark')"
                            )
                            page.get_by_role("button", name="테마 전환").click()
                            toggled_dark = page.evaluate(
                                "() => document.documentElement.classList.contains('dark')"
                            )
                            assert toggled_dark != initial_dark, "Theme toggle did not switch dark class"
                            _assert_no_overflow(page, f"ko toggled-theme / @ {width}px")

                            # Switch to English and check core routes
                            _set_lang(page, "en")
                            expect(page.get_by_role("heading", name="Research Workspace")).to_be_visible()
                            _assert_no_overflow(page, f"en / @ {width}px")

                            for route, expected_heading in (
                                ("/discover", "Discovery & Candidate Triage"),
                                ("/projects", "Research Projects"),
                                (f"/projects/{seed_project['id']}", seed_project["title"]),
                                ("/reviews", "Reviews & Approval Queue"),
                                ("/inputs", "Prepared Inputs & Dataset Manifests"),
                                ("/runs", "Analysis & Agent Runs"),
                                ("/activity", "Lab Audit Log"),
                                ("/settings", "Settings & Operational Status"),
                            ):
                                page.goto(f"{root}{route}")
                                expect(page.get_by_role("heading", name=expected_heading, exact=True)).to_be_visible()
                                _assert_no_overflow(page, f"en {route} @ {width}px")

                            print(f"Passed responsive layout, theme & bilingual check at {width}px")

                        # ------------------------------------------------------------------
                        # 2. Truthful Unknown Provider Cost + Reserved-Basin Panel Check
                        # ------------------------------------------------------------------
                        page.set_viewport_size({"width": 1280, "height": 900})
                        page.goto(f"{root}/projects/{seed_project['id']}")
                        _set_lang(page, "en")
                        expect(page.get_by_role("heading", name=seed_project["title"])).to_be_visible()
                        # Seed project has an outstanding unpriced reservation -> must display Unknown
                        expect(page.locator("dd", has_text="Unknown").first).to_be_visible()
                        # Hydrology project exposes S1 top-level reserved_evaluation_action panel
                        expect(page.get_by_text("Reserved-Basin Holdout Evaluation")).to_be_visible()
                        page.get_by_role("tab", name="Run Compare").click()
                        expect(page.get_by_text("Provider Run Telemetry & Retry-Chain Comparison")).to_be_visible()
                        expect(page.locator("tbody td", has_text="Unknown").first).to_be_visible()
                        _set_lang(page, "ko")
                        expect(page.locator("dd", has_text="미확인").first).to_be_visible()
                        expect(page.locator("tbody td", has_text="미확인").first).to_be_visible()
                        _set_lang(page, "en")

                        # ------------------------------------------------------------------
                        # 3. Full End-to-End Interactive Research Control Room Workflow
                        #    + Sequential Modal Typing Regression Check
                        # ------------------------------------------------------------------
                        page.goto(root)
                        _set_lang(page, "en")
                        expect(page.get_by_role("heading", name="Research Workspace")).to_be_visible()

                        # Create a new study via modal using real sequential typing (proves no focus-stealing)
                        page.get_by_role("button", name="New Study", exact=True).click()
                        dialog = page.get_by_role("dialog")
                        expect(dialog).to_be_visible()
                        page.wait_for_timeout(40)
                        title_input = dialog.locator("input").first
                        title_input.click()
                        title_input.press_sequentially("Chromium E2E Run Compare Study", delay=10)
                        assert title_input.input_value() == "Chromium E2E Run Compare Study", (
                            f"Modal focus jumped while typing title: got {title_input.input_value()!r}"
                        )
                        active_tag = page.evaluate("() => document.activeElement?.tagName")
                        assert active_tag == "INPUT", f"Expected focus to remain on INPUT, got {active_tag}"

                        question_area = dialog.locator("textarea").first
                        question_area.click()
                        question_area.press_sequentially(
                            "Does the synthetic MAE fixture produce comparable immutable runs across revisions?",
                            delay=5,
                        )
                        assert question_area.input_value().endswith("across revisions?"), (
                            "Modal focus jumped while typing question textarea"
                        )
                        dialog.get_by_role("button", name="Create Study").click()
                        expect(page.get_by_role("heading", name="Chromium E2E Run Compare Study")).to_be_visible()
                        _assert_no_overflow(page, "new project workbench @ 1280px")

                        # G1 Literature: Fill template -> Submit -> Accept
                        page.get_by_role("button", name="Fill Synthetic Template").click()
                        page.get_by_role("button", name="Submit for Gate Review").click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()
                        page.get_by_placeholder("Document what you verified").fill("Verified G1 literature fixture.")
                        page.get_by_role("button", name="Accept (G1)").click()
                        expect(page.get_by_text("G2 · Hypothesis Submission")).to_be_visible()

                        # G2 Hypothesis: Invoke mock assistant role -> Fill template -> Submit -> Accept
                        page.get_by_role("button", name="Invoke Role Suggestion").click()
                        expect(page.get_by_text("Recorded Suggestions")).to_be_visible()
                        page.get_by_role("button", name="Fill Synthetic Template").click()
                        page.get_by_role("button", name="Submit for Gate Review").click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()
                        page.get_by_placeholder("Document what you verified").fill("Verified G2 protocol fixture.")
                        page.get_by_role("button", name="Accept (G2)").click()
                        expect(page.get_by_text("G3 · Data Provenance Submission")).to_be_visible()

                        # G3 Data: Invoke mock data curator -> Fill template -> Submit -> Accept
                        page.get_by_role("button", name="Invoke Role Suggestion").click()
                        page.get_by_role("button", name="Fill Synthetic Template").click()
                        page.get_by_role("button", name="Submit for Gate Review").click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()
                        page.get_by_placeholder("Document what you verified").fill("Verified G3 synthetic dataset.")
                        page.get_by_role("button", name="Accept (G3)").click()
                        expect(page.get_by_text("G4 · Isolated Deterministic Analysis")).to_be_visible()

                        # G4 Analysis Run #1 -> Accept -> Reopen G4 -> Run #2 (for Run Comparison)
                        page.get_by_role("button", name="Execute Method").first.click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()
                        page.get_by_placeholder("Document what you verified").fill("Verified G4 fixture run 1.")
                        page.get_by_role("button", name="Accept (G4)").click()
                        expect(page.get_by_text("G5 · Validation Submission")).to_be_visible()

                        # Reopen analysis stage so we have 2 immutable analysis runs across revisions
                        page.get_by_role("button", name="Reopen / Revise Stage").click()
                        revise_modal = page.get_by_role("dialog")
                        revise_modal.locator("select").select_option("analysis")
                        revise_modal.locator("textarea").last.fill("Re-running deterministic fixture to verify Run Compare.")
                        revise_modal.get_by_role("button", name="Reopen Stage").click()
                        expect(page.get_by_text("G4 · Isolated Deterministic Analysis")).to_be_visible()

                        page.get_by_role("button", name="Execute Method").first.click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()

                        # Verify Run Compare tab (Analysis + Provider sub-views)
                        page.get_by_role("tab", name="Run Compare").click()
                        expect(page.get_by_text("SYNTHETIC DEMO").first).to_be_visible()
                        expect(page.get_by_text("Metric Diff Table (Exact Δ)")).to_be_visible()
                        expect(page.get_by_text("lower is better").first).to_be_visible()
                        _assert_no_overflow(page, "Run Compare Analysis @ 1280px")

                        # Also verify Run Compare at mobile 360px
                        page.set_viewport_size({"width": 360, "height": 860})
                        _assert_no_overflow(page, "Run Compare Analysis @ 360px")
                        page.set_viewport_size({"width": 1280, "height": 900})

                        # Switch to Provider Runs comparison sub-tab & inspect receipt drawer
                        page.get_by_role("button", name="Agent / Provider Runs").click()
                        expect(page.get_by_text("Provider Run Telemetry & Retry-Chain Comparison")).to_be_visible()
                        page.locator("tbody button").first.click()
                        drawer = page.get_by_role("dialog", name="Immutable Record Inspector")
                        expect(drawer).to_be_visible()
                        page.keyboard.press("Escape")
                        expect(drawer).to_be_hidden()

                        # Verify Provenance Graph zoom controls + Table view + RecordDrawer
                        page.get_by_role("tab", name="Provenance Graph").click()
                        expect(page.get_by_role("img", name="Research provenance graph")).to_be_visible()
                        page.get_by_role("button", name="Zoom in").click()
                        expect(page.get_by_text("120%")).to_be_visible()
                        page.get_by_role("button", name="Reset zoom to 100%").click()
                        expect(page.get_by_text("100%")).to_be_visible()
                        page.get_by_role("button", name="Table", exact=True).click()
                        page.locator("tbody tr").first.click()
                        expect(page.get_by_role("dialog", name="Immutable Record Inspector")).to_be_visible()
                        page.keyboard.press("Escape")

                        # Verify 409 Conflict recovery banner on stale revision
                        page.get_by_role("tab", name="Stage Workbench").click()
                        created_id = page.url.rstrip("/").split("/")[-1]
                        proj_snapshot, _ = store.read_project(created_id)
                        workflow.revise(
                            store,
                            created_id,
                            proj_snapshot["revision"],
                            "cli-stale-trigger",
                            "cli-concurrent-operator",
                            "analysis",
                            "Concurrent CLI revision to trigger 409 recovery check",
                        )
                        expecting_conflict_status = True
                        page.get_by_placeholder("Document what you verified").fill("Stale revision decision attempt")
                        page.get_by_role("button", name="Accept (G4)").click()
                        expect(page.get_by_role("alert")).to_be_visible()
                        expect(page.get_by_text("Revision Conflict Detected (409 Conflict")).to_be_visible()
                        expecting_conflict_status = False
                        page.get_by_role("button", name="Reload Latest State").click()
                        expect(page.get_by_role("alert")).to_be_hidden()

                        # Complete G4 -> G5 -> G6 (legacy single-claim first to verify null claim rendering)
                        page.get_by_role("button", name="Execute Method").first.click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()
                        page.get_by_placeholder("Document what you verified").fill("Accept G4 after reload.")
                        page.get_by_role("button", name="Accept (G4)").click()
                        expect(page.get_by_text("G5 · Validation Submission")).to_be_visible()

                        page.get_by_role("button", name="Fill Synthetic Template").click()
                        page.get_by_role("button", name="Submit for Gate Review").click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()
                        page.get_by_placeholder("Document what you verified").fill("Accept G5 validation.")
                        page.get_by_role("button", name="Accept (G5)").click()
                        expect(page.get_by_text("G6 · Manuscript Submission")).to_be_visible()

                        # Submit G6 with 0 structured claims -> omits "claims" -> S1 legacy_claim with null type/status
                        page.get_by_role("button", name="Fill Synthetic Template").click()
                        page.get_by_role("button", name="Submit for Gate Review").click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()
                        page.get_by_role("tab", name="Manuscript & Export").click()
                        expect(page.get_by_text("Claim-Evidence Review Table (1)")).to_be_visible()
                        expect(page.get_by_text("Not specified").first).to_be_visible()
                        _assert_no_overflow(page, "Manuscript Legacy Claim Table @ 1280px")

                        # Now reopen G6 and submit LIVE S1 multi-claim manuscript
                        page.get_by_role("tab", name="Stage Workbench").click()
                        page.get_by_role("button", name="Reopen / Revise Stage").click()
                        revise_modal = page.get_by_role("dialog")
                        revise_modal.locator("select").select_option("manuscript")
                        revise_modal.locator("textarea").last.fill("Add structured S1 multi-claim entries.")
                        revise_modal.get_by_role("button", name="Reopen Stage").click()
                        expect(page.get_by_text("G6 · Manuscript Submission")).to_be_visible()

                        page.get_by_role("button", name="Fill Synthetic Template").click()
                        # Add 2 claims, delete first, add another -> verifies non-colliding IDs (claim-2, claim-3)
                        page.get_by_role("button", name="Add Claim").click()
                        page.get_by_role("button", name="Add Claim").click()
                        page.get_by_role("button", name="Remove").first.click()
                        page.get_by_role("button", name="Add Claim").click()
                        expect(page.get_by_text("#1 · claim-2")).to_be_visible()
                        expect(page.get_by_text("#2 · claim-3")).to_be_visible()

                        claim_textareas = page.get_by_placeholder("Write a specific, traceable claim")
                        claim_limits = page.get_by_placeholder("State uncertainty, scope limits and confounders")
                        claim_textareas.nth(0).fill("Prediction MAE is lower than baseline MAE on the ten fixture rows.")
                        claim_limits.nth(0).fill("Synthetic ten-row fixture only; no empirical generalization.")
                        # Link first eligible evidence record to claim-2 (supported)
                        support_select = page.get_by_label("Select supporting evidence for claim-2")
                        first_ev_val = support_select.locator("option").nth(1).get_attribute("value")
                        assert first_ev_val, "Expected at least one eligible evidence record in selector"
                        support_select.select_option(first_ev_val)

                        # Set claim-3 to insufficient (no evidence required) with limitations
                        claim_textareas.nth(1).fill("External generalization beyond the tutorial fixture is untested.")
                        claim_limits.nth(1).fill("No out-of-sample empirical dataset was evaluated.")
                        claim_cards = page.locator("div.space-y-3.rounded-lg.border")
                        claim_cards.nth(1).locator("select").nth(1).select_option("insufficient")

                        page.get_by_role("button", name="Submit for Gate Review").click()
                        expect(page.get_by_text("Human Gate Decision Pending")).to_be_visible()

                        page.get_by_role("tab", name="Manuscript & Export").click()
                        expect(page.get_by_text("Claim-Evidence Review Table (2)")).to_be_visible()
                        expect(page.get_by_text("Prediction MAE is lower than baseline MAE")).to_be_visible()
                        expect(page.get_by_text("External generalization beyond the tutorial fixture")).to_be_visible()
                        _assert_no_overflow(page, "Manuscript Multi-Claim Table @ 1280px")

                        # ------------------------------------------------------------------
                        # 4. Live S1 Independent Reproduction Modal (POST /reproductions)
                        # ------------------------------------------------------------------
                        page.get_by_role("tab", name="Stage Workbench").click()
                        page.get_by_role("button", name="Record Report").click()
                        repro_dialog = page.get_by_role("dialog", name="Record Independent Reproduction Report")
                        expect(repro_dialog).to_be_visible()

                        # Verify method SHA-256 is prefilled from result.method.sha256 (64 lowercase hex)
                        _, proj_records = store.read_project(created_id)
                        latest_run = [r for r in proj_records if r["kind"] == "run" and r["payload"].get("status") == "succeeded"][-1]
                        expected_method_sha = latest_run["payload"]["result"]["method"]["sha256"]
                        method_sha_input = repro_dialog.locator("input[placeholder='64-hex sha256…']").nth(0)
                        assert method_sha_input.input_value() == expected_method_sha, (
                            f"Expected method_sha256={expected_method_sha}, got {method_sha_input.input_value()}"
                        )
                        assert method_sha_input.input_value() != latest_run["sha256"], (
                            "method_sha256 must never fall back to record.sha256"
                        )

                        # Client-side validation rejects non-numeric metric values
                        metrics_input = repro_dialog.locator("input[placeholder*='monthly_median_mae']")
                        notes_area = repro_dialog.locator("textarea")
                        metrics_input.fill('{"prediction_mae": "not-a-number"}')
                        notes_area.click()
                        notes_area.press_sequentially("Re-ran deterministic fixture locally.", delay=8)
                        assert notes_area.input_value() == "Re-ran deterministic fixture locally.", (
                            "Modal focus jumped while typing reproduction notes"
                        )
                        repro_dialog.get_by_role("button", name="Save Reproduction Report").click()
                        expect(repro_dialog.get_by_role("alert")).to_be_visible()
                        expect(repro_dialog.get_by_text("must be a finite number")).to_be_visible()

                        # Fix metrics JSON and submit to live S1 POST /reproductions endpoint
                        metrics_input.fill('{"prediction_mae": 0.25, "baseline_mae": 0.5}')
                        repro_dialog.get_by_role("button", name="Save Reproduction Report").click()
                        expect(repro_dialog).to_be_hidden()

                        # Verify report persists & renders cleanly while synthetic study stays DEMO
                        expect(page.get_by_text("Re-ran deterministic fixture locally.")).to_be_visible()
                        expect(page.get_by_text("Same Data")).to_be_visible()
                        expect(page.get_by_text("Illustrative · synthetic workflow")).to_be_visible()

                        # Verify Provenance Graph does NOT stamp an L3 badge on synthetic reproduction node
                        page.get_by_role("tab", name="Provenance Graph").click()
                        expect(page.get_by_role("img", name="Research provenance graph")).to_be_visible()
                        svg_l3_count = page.locator("svg text", has_text="L3").count()
                        assert svg_l3_count == 0, f"Synthetic reproduction node must not show L3 badge (found {svg_l3_count})"

                        # Verify Discovery 2-pane explorer + Crossref tab
                        page.goto(f"{root}/discover")
                        expect(page.get_by_role("heading", name="Discovery & Candidate Triage")).to_be_visible()
                        page.get_by_role("button", name="Crossref Metadata Cache").click()
                        expect(page.get_by_text("Bounded Crossref Bibliographic Lookup")).to_be_visible()

                        # Verify Reviews queue
                        page.goto(f"{root}/reviews")
                        expect(page.get_by_role("heading", name="Reviews & Approval Queue")).to_be_visible()

                        # Verify Ctrl+K Command Palette first-open typing (must not clear query when fetchDiscovery resolves)
                        page.keyboard.press("Control+k")
                        palette = page.get_by_role("dialog", name="Quick Search & Command Palette")
                        expect(palette).to_be_visible()
                        palette_input = palette.locator("input")
                        palette_input.press_sequentially("Settings", delay=12)
                        assert palette_input.input_value() == "Settings", (
                            f"CommandPalette cleared query on first open: got {palette_input.input_value()!r}"
                        )
                        page.keyboard.press("Enter")
                        expect(page.get_by_role("heading", name="Settings & Operational Status")).to_be_visible()

                        assert not page_errors, f"Uncaught page errors detected: {page_errors}"
                        assert not console_errors, f"Console errors detected: {console_errors}"
                        print("Passed full Chromium E2E control room, S1 claims/reproduction, Unknown cost, 409 & Ctrl+K checks!")
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    check()
