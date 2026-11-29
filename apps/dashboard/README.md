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
- `/discover` — **Discovery 2.0** with 4 sub-tabs (`?tab=catalogue|arxiv|domains|import`):
  - **Public Catalogue**: 2-pane bilingual curated briefs explorer with custom domain awareness, 5-dimension feasibility chart, private triage history, Accept/Defer/Decline modals, and Crossref bounded metadata cache viewer/refresh.
  - **arXiv & LLM Gap Discovery**: Live arXiv search (`export.arxiv.org` with explicit network disclosure and `409` polite cooldown handling), offline snapshot history, escaped plain-text paper cards with selection checkboxes, local LLM research-gap synthesizer (`mock` / `llama.cpp` / `openai_compat`), and synthesized proposals review queue badging every item **`UNVERIFIED LLM PROPOSAL` / `미검증 LLM 제안`** with verified `cited_arxiv_ids`, conspicuous `ungrounded_citations` warnings, and 4-check G1 acceptance.
  - **Custom Domains**: Built-in + custom domain registry, 1-click starter preset cards (`World Models & JEPA`, `Materials Science`, `Computational Neuroscience`) that pre-fill the registration/refinement modal with explicit safety attestation (never auto-registered), and verbatim `422` safety refusal alerts.
  - **Import Public Brief (Portal P1)**: Paste or upload a `schema_version: 1` public problem brief JSON for data-only validation (`data_only: true`, `permissions_granted: []`, `executable_content: "none"`).
- `/projects` — Filterable research registry and New Study creation modal (dynamically resolving built-in and custom domains).
- `/projects/:id` — Interactive Project Workbench with:
  - Visual G1–G7 pipeline stepper and 409 stale-revision conflict recovery banner (`Reload Latest State`)
  - Schema-guided stage submission forms (with synthetic fixture, CAMELS-KR, and **Variable-Stars** pilot templates plus optional structured multi-claim editor at G6)
  - Human gate review panel, isolated analysis runner (`fixture`, `camels-run`, `variable-stars-run`) + metric comparison charts, and method-aware **Reserved-Basin / Reserved-Sample Holdout Evaluation** panel (`camels-eval-reserved` / `variable-stars-eval-reserved` with explicit `confirm_reserved_once` checkbox, SHA-256 selector, and `lab_prior_uses` disclosure)
  - Dedicated **Run Compare** tab for side-by-side comparison of 2+ immutable runs (including `reserved_evaluation` records) across revisions (zero-anchored grouped SVG bar chart handling negative/zero metrics cleanly, exact metric Δ table with directional coloring only for error metrics, truthful `method.sha256`, conspicuous `SYNTHETIC DEMO` warnings, and provider run telemetry with truthful `Unknown` cost/tokens and `retry_of` links)
  - Bounded agent role assistant (`mock`, local `llama.cpp`, or configured `openai_compat`) and **Independent Reproduction / L3** card (`POST /api/v1/projects/{id}/reproductions` with target analysis run selector and strict numeric metrics validation)
  - Interactive SVG Provenance DAG (with zoom/reset controls, upstream/downstream hover lineage highlight, and `reproduces` / `evaluated_by` / `contradicts` edge colors) + keyboard-accessible table view
  - Immutable record inspector drawer, manuscript viewer with Claim-Evidence Review Table (rendering legacy `null` type/status truthfully as `Not specified`), local bundle export (`synthetic_software_walkthrough` / `empirical_local_bundle`), and **Portal P1 Public Result Manifest Preview** modal (copy/download sanitized JSON for manual human PR review — never auto-published)
- `/reviews` — Cross-project human review and approval queue.
- `/inputs` — Pinned source verification (CAMELS-KR + **Variable-Stars** prepared development & reserved SHA-256 digests and CLI instructions), observation coverage charts, and project dataset manifests.
- `/runs` — Cross-project analysis and agent run telemetry plus role quotas.
- `/activity` — Append-only cross-project audit log.
- `/settings` — Local operator identity, private storage details, **Provider & Budget Configuration** (`endpoint_url` with llama-server/Ollama/vLLM/LM Studio quick presets, `allow_remote`, `default_model`, call budgets, timeout, env-var name `api_key_env` only — never secret values), manual endpoint health & model discovery probe, **Offline Safeguards Evaluation Harness** (`POST /api/v1/evaluation/run`, 12 deterministic checks), and permitted domain registry overview.
- **Global Command Palette (`Ctrl+K` / `⌘K`)** — Keyboard-first quick jump across projects, candidate briefs, Discovery 2.0 tabs, views, theme toggle, and KO/EN language switcher.

## Verification

```bash
# Typecheck and rebuild static bundle
cd apps/dashboard/web && npm run typecheck && npm run build

# Python unit/API checks, lint, and full real-Chromium E2E verification (ephemeral port 0)
make check && make lint && python3 -m tests.browser_smoke
```
