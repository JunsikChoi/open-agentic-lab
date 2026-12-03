# DESIGN.md — Open Agentic Lab Design System (ODS v1.0)

> **Single Source of Truth for Humans & AI Builders.**  
> Every UI Bead (`ui-new`, `ui-fix`) in `open-agentic-lab` MUST follow this specification, reference semantic tokens generated from [`design/tokens.json`](design/tokens.json), and pass automated token/contrast/accessibility checks.

---

## 1. Brand Identity & Design Principles

**Brand Language**: **Editorial Copper & Warm Archival Stone** (*"Human-Centered Precision · Archival Research Control Room"*, VisualGate Option 4 approved).  
Both the local React Control Room (`apps/dashboard/web/`) and the static Public Research Portal (`apps/portal/`) share one cohesive visual family derived from `design/tokens.json`.

### Five Non-Negotiable Principles
1. **Scientific Honesty First (과학적 정직성 우선)**:
   - Never style unverified LLM proposals (`agent`), synthetic demos (`demo`), or unknown costs (`Unknown`) to look like verified empirical evidence (`verified` / L2–L3).
   - `demo` outputs and charts MUST always carry explicit `SYNTHETIC DEMO` labeling and visual hatch/pattern distinction.
   - `holdout` (reserved evaluation samples) MUST always appear visually locked with an amber lock treatment and require an explicit 2-step `ConfirmDialog` before single-use evaluation.
2. **Semantic Tokens Only — Zero Raw Magic Colors**:
   - Component code (`*.tsx`, `*.css`) MUST NOT hardcode Tailwind raw palette classes (`bg-slate-*`, `text-blue-*`, `dark:bg-[#...]`) or raw Hex colors.
   - Always use ODS semantic tokens (`--bg-surface-1`, `--fg-primary`, `--intent-verified-*`, `--viz-series-*`).
3. **Bilingual Typographic Clarity (KO/EN Parity)**:
   - Minimum allowed font size anywhere in the UI is **`12px` (`caption`)**. Sub-12px arbitrary sizes (`text-[9px]`, `text-[10px]`, `text-[11px]`) are forbidden.
   - Korean copy uses `word-break: keep-all`, crisp optical tracking (`-0.025em` to `-0.03em` on display/title), and generous line-height (`1.45–1.6` for prose).
   - All numeric measurements, hashes, revisions, dates, and MAE/correlation metrics MUST use `--font-mono` with `font-variant-numeric: tabular-nums`.
4. **Progressive Disclosure & 1-Screen Primary Action**:
   - Surface the highest-priority human decision (pending G1–G7 gates, checksum errors, 409 conflicts) above the fold.
   - Break complex multi-step workflows (Workbench, Discovery 2.0) into focused zones with sticky context headers and collapsible inspector rails.
5. **Accessibility & Offline Sovereignty**:
   - Strict WCAG 2.2 AA compliance (text ≥ 4.5:1, UI/focus/charts ≥ 3.0:1, verified automatically against `design/tokens.json`).
   - Full keyboard operation: Focus Trap + `Escape` + focus restoration on every `Modal`, `Drawer`, `ConfirmDialog`, and `CommandPalette`.
   - Minimum interactive target size: `36×36px` desktop, `44×44px` on coarse pointers (mobile).
   - Zero external CDN fonts or remote assets (`Content-Security-Policy: font-src 'self' data:`).

---

## 2. Token Architecture (`design/tokens.json`)

| Tier | Namespace | Example | Rule |
| --- | --- | --- | --- |
| **Tier 1 · Primitive** | `primitive.*` | `stone.900`, `copper.600`, `space.4` | Raw values only. **Never referenced directly in TSX.** |
| **Tier 2 · Semantic** | `semantic.{light,dark}.*` | `--bg-canvas`, `--bg-surface-1`, `--fg-primary`, `--intent-verified-fg`, `--viz-series-1` | Automatically switches between Light and Dark modes. **Primary API for components.** |
| **Tier 3 · Component** | `component.*` | `--btn-height-md`, `--sidebar-expanded`, `--touch-coarse-min` | Governs geometry, layout chrome, and hit targets. |

### Surface Layering (IBM Carbon-inspired, Light & Dark)
- **Layer 0 (`--bg-canvas`)**: Warm archival stone canvas (`#FAF8F5` light / `#100F0D` dark).
- **Layer 1 (`--bg-surface-1`)**: Primary cards, panels, sidebar rail (`#FFFFFF` light / `#161412` dark).
- **Layer 2 (`--bg-surface-2`)**: Nested sub-cards, summary strips, inset sections (`#FCFBFA` light / `#1D1A17` dark).
- **Subtle (`--bg-surface-subtle`)**: Table headers, segmented control track, hover backgrounds (`#F2EFE9` light / `#26221E` dark).
- **Overlay (`--bg-elevated` + `--bg-scrim`)**: Modals, drawers, popovers, command palette.

### Domain Semantic Intents (7 Tones + Accent)
| Intent Token | Scientific / Operational Meaning |
| --- | --- |
| `accent` (Editorial Copper) | Brand signature (`#B8431B` light / `#F28B66` dark), primary CTAs, active navigation, focus ring |
| `verified` (Emerald) | Human-accepted gates (G1–G7), L2/L3 verified records, passed checks |
| `info` (Blue) | Drafts, active development estimates, neutral informational state |
| `attention` (Amber) | Pending human review, `changes_requested`, `409 Conflict`, qualified claims |
| `danger` (Rose) | Failed runs, rejected gates, contradicted claims, safety refusals |
| `agent` (Violet) | **Model-generated unverified suggestions** (`model_suggestion`, `UNVERIFIED LLM PROPOSAL`) |
| `demo` (Cyan + Hatch) | **Synthetic fixture / illustrative walkthrough** (never empirical evidence) |
| `holdout` (Deep Amber + Lock) | **Locked reserved evaluation sample** (single-use, uninspected) |

### Data Visualization Tokens (Okabe-Ito Colorblind-Safe)
- Use `--viz-series-1` through `--viz-series-8`, `--viz-grid`, `--viz-axis`, `--viz-baseline`.
- Always pair color with a **secondary visual channel** (stroke dash pattern, point marker shape, or direct text label) so charts and `ProvenanceGraph` edges remain distinguishable without color perception.

---

## 3. Typography & Spacing Scale

- **Font Stacks**:
  - UI Sans: `"Wanted Sans Variable", "Pretendard Variable", "Pretendard", "Inter", "Noto Sans KR", ...` (self-hosted lightweight subset under `/fonts/`, zero external requests).
  - Numeric/Code Mono: `"JetBrains Mono", "IBM Plex Mono", ui-monospace, ...` with `tabular-nums`.
  - Portal (v2 · Modern Research Lab): the same sans + mono stacks (`--portal-font-sans` / `--portal-font-mono`), self-hosted through `apps/portal/fonts.css` → `./fonts/`. The legacy `--portal-font-serif-ko`/`-en` tokens are still generated but no longer used by the portal UI.
- **9-Step Scale**: `display-lg (28px)` → `title-lg (20px)` → `title-md (16px)` → `heading-sm (14px)` → `body-md (14px)` → `body-sm (13px)` → `label-md (13px)` → `caption (12px min)` · `mono-data (12.5px)`.
- **Spacing Grid**: Strict 4px increments (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64px`).

---

## 4. ODS Component Primitives (`apps/dashboard/web/src/design-system/`)

Builders MUST import from `@/design-system` (or `../design-system`) rather than styling raw `<button>`, `<input>`, `<select>`, `<textarea>`, or ad-hoc overlays.

| Category | Primitives | Key Accessibility & Behavior Contract |
| --- | --- | --- |
| **Core Actions** | `Button`, `IconButton`, `ButtonGroup`, `LinkButton` | `variant`: `primary \| secondary \| outline \| ghost \| danger`; `size`: `sm (32px inline utility only, 44px coarse) \| md (36px default, 44px coarse) \| lg (44px)`; primary & triage actions MUST use `md` or `lg`; preserves width on `loading` |
| **Form Controls** | `FormField`, `TextInput`, `TextArea`, `Select`, `Checkbox`, `Switch`, `SegmentedControl` | Automatic `id`/`htmlFor`, `aria-describedby` for hint & error, `aria-invalid`, consistent focus ring |
| **Surface & Data** | `Surface`, `Panel`, `Badge`, `StatusDot`, `DataTable`, `KeyValueList`, `HashChip`, `CodeBlock` | Layer 1/2 support, tabular numeric alignment, responsive mobile layout, clipboard copy feedback |
| **Navigation** | `Tabs`, `Stepper`, `Accordion`, `Breadcrumb` | Roving `tabIndex` arrow-key navigation, URL query sync where appropriate, explicit G1–G7 gate status |
| **Feedback & Overlay** | `Modal`, `ConfirmDialog`, `Drawer`, `AlertBanner`, `ConflictBanner`, `Toast`, `Skeleton`, `EmptyState` | Mandatory Focus Trap, `Escape` close, background scroll lock, focus restoration, `aria-live="polite"` |

---

## 5. Do / Don't Rules for AI Builders & Red-Teamers

- **DO** compose screens from ODS primitives and keep page/feature files under **400 lines**.
- **DO** test every UI change across `360px`, `768px`, `1024px`, `1440px`, both `Light`/`Dark`, and both `ko`/`en`.
- **DO** run `VisualGate` (`playbooks/visual-gate.md`) before writing production code for any `ui-new` Bead.
- **DON'T** write `bg-slate-*`, `text-blue-*`, `dark:bg-[#...]`, or raw Hex literals in TSX files.
- **DON'T** introduce `text-[9px]`, `text-[10px]`, or `text-[11px]`.
- **DON'T** create new modals or drawers without Focus Trap, `aria-modal="true"`, and `Escape` handling.
- **DON'T** load Google Fonts, CDN scripts, or remote icons; all assets must respect `apps/api/server.py` CSP (`'self'`).
- **DON'T** weaken or obscure `SYNTHETIC DEMO`, `UNVERIFIED LLM PROPOSAL`, `Unknown` cost, or holdout warnings for aesthetics.

---

## 6. Implementation Status (ODS v1.0)

| Phase | Status | What exists |
| --- | --- | --- |
| Phase 0 · Spec (`oal-qbo.1`) | **Implemented** | This book, `design/tokens.json`, ADR 0006. |
| Phase 1 · Foundation & Primitives (`oal-qbo.2`–`oal-qbo.5`) | **Implemented** | `scripts/build_tokens.py` (stdlib-only; resolves references, fails closed on missing keys/cycles, verifies every `contrast_contracts` pair in Light and Dark) emits `apps/dashboard/web/src/styles/tokens.css` and `apps/portal/tokens.css`. Offline fonts: Pretendard 1.3.9 KS X 1001 subset (400/500/600/700) + JetBrains Mono Latin variable (1.06 MiB total). All 28 ODS primitives in `apps/dashboard/web/src/design-system/index.ts` (`actions`, `forms`, `surface`, `data`, `navigation`, `overlay` with cyclic Focus Trap & single-flight `ConfirmDialog`, `feedback`), dev-only `/design-system` showcase route, and Vitest + Testing Library suite. |
| Phase 2 · Shell, Workspace & Discovery 2.0 (`oal-qbo.6`–`oal-qbo.7`) | **Implemented** | Collapsible sidebar rail (248↔64px), Breadcrumb header, mobile ODS Drawer, `CommandPalette` (stable ID selection), `CreateProjectModal`, `WorkspacePage` Actionable Hero Strip, `ProjectsPage`, `ReviewsPage`, `ActivityPage`, Discovery 2.0 3-step arXiv/LLM discovery bar + sticky selection bar, `InputsPage`, `RunsPage`, `SettingsPage` (all decomposed `<= 400` lines, 0 raw palette/hex/sub-12px). |
| Phase 3 · Workbench & Data Viz (`oal-qbo.8`–`oal-qbo.9`) | **Implemented** | `ProjectWorkbenchPage` (1,633→164 lines + `components/workbench/` modules `<= 400`L) with Sticky Study Header (`min-width:1024px` & `min-height:820px`), G1–G7 Stepper, 2-Column Split + Evidence & Gate Inspector Rail, target-bound `ConfirmDialog` for holdout & export, 409 draft-preserving `ConflictBanner`, `honestTone` synthetic guards, `RecordDrawer`/`PublicManifestModal`; `Charts`, `RunComparePanel`, `ProvenanceGraph` (`--viz-*` tokens, zero raw hex, colorblind dual-encoding, `SYNTHETIC DEMO` hatch, unit-mismatch & numeric-overflow guards, screen-reader sibling `<button>` DAG nodes with keyboard navigation). Legacy `components/ui.tsx` removed. |
| Phase 4 · Portal & Token linter (`oal-qbo.10`) | **Implemented** | `apps/portal/portal.css` imports `./tokens.css` and uses only `--portal-*` tokens (zero raw hex). `apps.portal.build` ships `tokens.css`, `fonts.css`, `portal.js` and `fonts/` next to `portal.css`. `scripts/check_design_tokens.py` (stdlib only; raw palette, raw hex, sub-12px type, CDN URLs, 400-line modules, quote-aware top-level portal token import, fail-closed missing/symlink checks) has `tests/test_design_tokens_lint.py`. `tests/browser_smoke.py` step 10 is the WCAG 2.2 AA and offline audit (skip link, dialog focus trap and restoration, ≥12px text, strict 36px desktop / 44px coarse width & height targets, zero non-loopback requests). All `/discover` triage controls use `md` (36px desktop / 44px coarse) with zero open deviations. `Tabs` honours the 44px coarse-pointer target. CI wiring is proposed in `docs/ODS_CI_PATCH_PROPOSAL.md` (HumanGate). |
| Portal v2 · Modern Research Lab | **Implemented** | Replaces the serif book cover with a sticky translucent header (copper mark, navigation, Light/Dark toggle persisted as `oal_portal_theme`, `한국어 / English` with `hreflang`), a dot-grid hero with the **universal English agent setup prompt** card (identical English text on KO and EN pages, 1-click copy with `aria-live` success/failure feedback), domain filter pills, a two-column bento card grid, criterion score bars, and `--portal-attention-*` / `--portal-danger-*` correction/retraction banners. `render_portal_css` adds ODS semantic aliases (`--portal-canvas`, `--portal-surface-*`, `--portal-border-*`, `--portal-accent*`, `--portal-on-accent`, `--portal-focus`, `--portal-{verified,attention,danger,info}-{bg,fg,border}`) and emits Dark for both `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` and `:root[data-theme="dark"]`. `apps/portal/portal.js` (no dependencies, no network) is optional progressive enhancement: without JavaScript the toggle and copy buttons stay `hidden` and every page remains readable. Candidate cards and detail pages carry no per-question agent prompts by design. The linter also scans `apps/portal/fonts.css` and `apps/portal/portal.js` when present. |
| Phase 4 · Final cross-review audit (`oal-qbo.11`) | **Implemented** | Independent `codex` adversarial audit of the complete ODS v1.0 release across accessibility, CSP/XSS, scientific honesty (synthetic export approval / study header demo guards), static bundle parity, and automated verification. |

Verify: `python3 scripts/build_tokens.py --check && python3 scripts/check_design_tokens.py && npm --prefix apps/dashboard/web test`.
