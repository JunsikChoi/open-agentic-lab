# 0004. Interactive React workbench over loopback-only CSRF-guarded API

Accepted 2026-11-29. Extends [ADR 0001](0001-local-foundation.md) for the local dashboard control room.

| Design issue | Decision and consequence |
| --- | --- |
| Read-only server-rendered HTML forced operators back to raw CLI commands and lacked visual provenance or metric inspection | Replace the server-rendered HTML views with a React + TypeScript + Vite + Tailwind CSS v4 single-page control room (`apps/dashboard/web/`), compiled to `apps/dashboard/static/` and served directly by `apps/api/server.py`. Running `python3 -m apps.api` remains a single local command with zero extra Python runtime dependencies. |
| Enabling web mutations on a loopback HTTP server risks cross-site request forgery or DNS rebinding | Every `POST /api/v1/*` route requires: (1) loopback host validation (`127.0.0.1` / `localhost` with exact port), (2) strict `Origin` and `Sec-Fetch-Site: same-origin` checks, (3) a per-server-process random `X-OAL-Token` header fetched via same-origin `GET /api/v1/lab`, and (4) strict JSON body parsing capped at 256 KiB. |
| Dashboard writes could bypass research integrity invariants | All web mutations invoke the exact same `Store`, `workflow`, `discovery` and `providers` functions used by the CLI. Every mutation enforces optimistic concurrency (`expected_revision`, returning `409 Conflict` on stale writes), idempotent `request_id` replay, explicit human gate rationales, and isolated seccomp analysis execution. No arbitrary shell commands, auto-execution on page load, or outbound publication endpoints exist. |
| Users need to inspect evidence lineage and analysis metrics without reading raw JSON | Expose read-only projections `/api/v1/projects/{id}/workbench`, `/api/v1/reviews`, `/api/v1/activity`, and `/api/v1/lab`. Render typed provenance DAGs with an accessible table alternative, coverage bars for pinned datasets, and metric comparison charts that preserve synthetic/demo labeling. |

Shared hosting, multi-user authentication, remote storage and external submission remain out of scope and require separate architectural decisions.
