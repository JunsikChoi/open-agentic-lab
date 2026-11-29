# Local Dashboard (`apps/dashboard`)

The local research control room is a **React 19 + TypeScript + Vite + Tailwind CSS v4** application located in `apps/dashboard/web/` and compiled into `apps/dashboard/static/`.

## Running the dashboard

Production / single-command local lab:

```bash
python3 -m apps.api --port 8766
```

Open `http://127.0.0.1:8766/`. The Python loopback server serves the compiled static assets from `apps/dashboard/static/` alongside the JSON API under `/api/v1/*`.

Frontend development with hot reload:

```bash
# Terminal 1: local Python API
python3 -m apps.api --port 8766

# Terminal 2: Vite dev server (proxies /api -> 127.0.0.1:8766)
cd apps/dashboard/web
npm install
npm run dev
```

Rebuild static assets after frontend edits:

```bash
make ui-build
```

## Implemented views

- `/` — Workspace overview: KPI strip, prioritized next-action queue, observational input readiness & coverage bars, G1–G7 portfolio table, and recent runs.
- `/discover` — 2-pane Discovery Explorer with KO/EN search, 5-dimension feasibility chart, private triage history, Accept/Defer/Decline modals, and Crossref bounded metadata cache viewer/refresh.
- `/projects` — Filterable research registry and New Study creation modal.
- `/projects/:id` — Interactive Project Workbench with:
  - Visual G1–G7 pipeline stepper and 409 stale-revision conflict recovery banner (`Reload Latest State`)
  - Schema-guided stage submission forms (with synthetic fixture and CAMELS-KR pilot templates plus optional structured multi-claim editor at G6)
  - Human gate review panel, isolated analysis runner + metric comparison charts, and dedicated **Reserved-Basin Holdout Evaluation** panel (`camels-eval-reserved` with explicit `confirm_reserved_once` checkbox, SHA-256 selector, and `lab_prior_uses` disclosure)
  - Dedicated **Run Compare** tab for side-by-side comparison of 2+ immutable runs (including `reserved_evaluation` records) across revisions (zero-anchored grouped SVG bar chart handling negative/zero metrics cleanly, exact metric Δ table with directional coloring only for error metrics, truthful `method.sha256`, conspicuous `SYNTHETIC DEMO` warnings, and provider run telemetry with truthful `Unknown` cost/tokens and `retry_of` links)
  - Bounded agent role assistant (`mock` or explicit local `llama.cpp`) and **Independent Reproduction / L3** card (`POST /api/v1/projects/{id}/reproductions` with target analysis run selector and strict numeric metrics validation)
  - Interactive SVG Provenance DAG (with zoom/reset controls, upstream/downstream hover lineage highlight, and `reproduces` / `evaluated_by` / `contradicts` edge colors) + keyboard-accessible table view
  - Immutable record inspector drawer, manuscript viewer with Claim-Evidence Review Table (rendering legacy `null` type/status truthfully as `Not specified`), and local bundle export (`synthetic_software_walkthrough` / `empirical_local_bundle`)
- `/reviews` — Cross-project human review and approval queue.
- `/inputs` — Pinned source verification, observation coverage charts, and project dataset manifests.
- `/runs` — Cross-project analysis and agent run telemetry plus role quotas.
- `/activity` — Append-only cross-project audit log.
- `/settings` — Local operator identity, private storage details, permitted domains, and manual `llama.cpp` health probe.
- **Global Command Palette (`Ctrl+K` / `⌘K`)** — Keyboard-first quick jump across projects, candidate briefs, views, theme toggle, and KO/EN language switcher.

## Verification

```bash
# Typecheck and rebuild static bundle
cd apps/dashboard/web && npm run typecheck && npm run build

# Python unit/API checks, lint, and full real-Chromium E2E verification (ephemeral port 0)
make check && make lint && python3 -m tests.browser_smoke
```
