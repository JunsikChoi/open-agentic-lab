# 0006. Unified Editorial Copper Design System (ODS v1.0), offline font bundling, and shared tokens

Accepted for ODS v1.0 Phase 0 (VisualGate Option 4 approved), 2026-12-03. Extends [ADR 0004](0004-interactive-dashboard.md) and aligns `apps/dashboard/web/` with `apps/portal/`.

## Context

An audit of commit `62a4ceb` identified four structural UI/UX debts accumulated during rapid S1–S4 delivery:

1. **Brand split**: The static public portal (`apps/portal/portal.css`) uses an archival-paper and deep-forest-green editorial identity, whereas the local React dashboard (`apps/dashboard/web/src/`) uses generic Tailwind slate/blue defaults with zero semantic CSS token layer (2,661 raw Tailwind palette classes and 33 hardcoded Hex literals across 29 files).
2. **Primitive and accessibility gaps**: Only 6 shared primitives exist in `ui.tsx`, resulting in 129 raw `<button>` and 81 raw form elements, 224 sub-12px font instances (`text-[10px]`/`text-[11px]`), missing modal focus traps, and an accessible-dialog gap on the mobile navigation drawer.
3. **Offline typography mismatch**: `index.css` declares `"Inter", "Pretendard", "Noto Sans KR"` and `"JetBrains Mono"`, but under the server's strict offline CSP (`font-src 'self' data:`) no webfont files are bundled, causing inconsistent system-font fallback across Linux/macOS/Windows workstations.
4. **Monolithic TSX maintenance bottleneck**: Five core UI files grew to 827–1,633 lines with zero frontend unit tests, creating merge-conflict and regression risk for parallel agentic builders.

## Decisions

| Issue | Decision and consequence |
| --- | --- |
| Unified brand identity | Adopt **Editorial Copper & Warm Archival Stone** as one design language shared by both the local Control Room and the Public Portal. Light mode uses warm archival stone canvas (`#FAF8F5`) with Editorial Copper (`#B8431B`/`#7C2D12`) accents; Dark mode uses a 4-layer Warm Stone hierarchy (`#100F0D` → `#161412` → `#1D1A17` → `#26221E`) with luminous Copper (`#F28B66`) accents. Scientific domain intents (`verified` emerald, `info` blue, `attention` amber, `danger` rose, `agent` violet, `demo` cyan, `holdout` deep amber) remain visually distinct from brand accent and never conflate model suggestions or synthetic demos with empirical evidence. |
| Single source of truth for tokens | Store all Primitive, Semantic (Light/Dark), Component, Elevation, Motion, Typography, and Data Visualization tokens in `design/tokens.json`. A zero-dependency Python stdlib generator (`scripts/build_tokens.py`, Phase 1) emits `apps/dashboard/web/src/styles/tokens.css` (Tailwind v4 `@theme` + CSS custom properties) and `apps/portal/tokens.css`, and mathematically validates every `contrast_contracts` pair against WCAG 2.2 AA (≥4.5:1 text, ≥3.0:1 UI/focus/chart). |
| Offline font bundling under strict CSP | Bundle lightweight, open-licensed (SIL OFL 1.1) subsetted variable WOFF2 fonts (`Wanted Sans Variable` or `Pretendard` Korean/Latin subset + `JetBrains Mono` Latin/numeric subset) locally inside `apps/dashboard/web/public/fonts/` (compiled into `apps/dashboard/static/fonts/`). Zero external network calls are made; `apps/api/server.py` CSP (`font-src 'self' data:`) remains unchanged and strict. Retain system-font fallback metrics in CSS if fonts are omitted in minimal builds. |
| Component architecture & AI governance | Author `DESIGN.md` at repository root as the authoritative Design System Book referenced by `harness.yaml` (`project.design_book`) and `VisualGate`. Build 28 typed ODS primitives under `apps/dashboard/web/src/design-system/` with Vitest + React Testing Library unit tests, enforce a ≥12px minimum font floor and 36px/44px touch targets, and add a static token linter (`scripts/check_design_tokens.py`) in Phase 4 to prevent raw palette/Hex regressions. |
| Large TSX modularization | Decompose `ProjectWorkbenchPage.tsx`, `DiscoveryArxivTab.tsx`, `ClaimsAndReproduction.tsx`, `DiscoveryPage.tsx`, and `SettingsPage.tsx` into cohesive ≤400-line modules during Phase 2–3 while preserving all existing routes, API contracts, CSRF/revision invariants, and bilingual KO/EN support. |

## Consequences

- No backend API routes, SQLite schemas, or seccomp isolation boundaries are altered by ODS v1.0.
- Bundling local subset fonts adds ~300–600 KiB to `apps/dashboard/static/fonts/` (and the source wheel) in exchange for consistent enterprise-grade Korean/English and tabular-numeric legibility on every Linux/macOS/Windows workstation offline. Licenses (`OFL-1.1`) will be documented beside the font assets.
- All `ui-new` phases (`Phase 0`, `Phase 2`, `Phase 3`) require explicit human `VisualGate` mockup approval before production component coding begins.
