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
- `/projects/:id` — Interactive Project Workbench with G1–G7 pipeline stepper, schema-guided stage submission forms (with synthetic fixture and CAMELS-KR pilot templates), human gate review panel, isolated analysis runner + metric comparison charts, bounded agent role assistant (mock or explicit local `llama.cpp`), interactive SVG Provenance DAG + accessible table, immutable record inspector drawer, manuscript viewer, and local bundle export.
- `/reviews` — Cross-project human review and approval queue.
- `/inputs` — Pinned source verification, observation coverage charts, and project dataset manifests.
- `/runs` — Cross-project analysis and agent run telemetry plus role quotas.
- `/activity` — Append-only cross-project audit log.
- `/settings` — Local operator identity, private storage details, permitted domains, and manual `llama.cpp` health probe.
