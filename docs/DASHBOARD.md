# Dashboard product specification

## Implemented local control room

Run `python3 -m apps.api --port 8766` using the same `OAL_DATA_DIR` or `--data-dir` as the CLI. The server binds to `127.0.0.1` and serves the compiled React + TypeScript + Tailwind CSS dashboard (`apps/dashboard/web/` → `apps/dashboard/static/`) alongside the versioned JSON API under `/api/v1/*` with zero extra Python runtime dependencies. See [ADR 0004](decisions/0004-interactive-dashboard.md).

All local mutations require loopback host verification, strict same-origin headers, a per-process random `X-OAL-Token` header fetched via `GET /api/v1/lab`, optimistic concurrency (`revision`), and idempotent `request_id` keys. Every write delegates to the same immutable SQLite journal and review invariants used by the CLI.

| Route | Implemented behavior |
| --- | --- |
| `/` | Workspace overview: truthful KPI strip, prioritized next-action queue, observational input readiness with coverage bars, G1–G7 portfolio table and recent runs |
| `/discover` | **Discovery 2.0** (`?tab=catalogue\|arxiv\|domains\|import`): 2-pane bilingual Public Catalogue + Crossref bounded cache; live arXiv search (`export.arxiv.org` disclosure, offline snapshot history, escaped paper cards) + local LLM research-gap synthesizer (`UNVERIFIED LLM PROPOSAL` badges, verified citations, ungrounded citation warnings, 4-check G1 acceptance); Custom Domains manager with starter presets (`world_models` / World Models & JEPA, `materials_science`, `computational_neuroscience`) requiring explicit safety attestation; and Portal P1 data-only public brief validator |
| `/projects` | Research registry filterable by stage/search, plus New Study creation modal resolving built-in and custom domains dynamically |
| `/projects/{id}` | Interactive Project Workbench: visual G1–G7 pipeline stepper, schema-guided stage submission forms (with synthetic fixture, CAMELS-KR, and Variable-Stars pilot templates plus optional structured multi-claim editor at G6), human gate review panel, 409 stale-revision recovery banner, isolated analysis runner (`fixture`, `camels-run`, `variable-stars-run`) + metric comparison charts, method-aware Reserved-Basin / Reserved-Sample Holdout Evaluation panel (`camels-eval-reserved` / `variable-stars-eval-reserved` with explicit `confirm_reserved_once` confirmation and `lab_prior_uses` disclosure), dedicated Run Compare view (side-by-side grouped SVG bar chart including reserved evaluations, exact metric Δ table, method SHA-256, and provider run telemetry + retry-chain comparison), bounded agent assistance panel (`mock`, `llama.cpp`, or configured `openai_compat`), Independent Reproduction / L3 card (`POST /api/v1/projects/{id}/reproductions`), interactive SVG Provenance DAG (with zoom/reset controls, upstream/downstream hover lineage highlight, and `reproduces`/`evaluated_by`/`contradicts` relations) + accessible table, immutable record inspector drawer, manuscript view with Claim-Evidence Review Table, local bundle export (`synthetic_software_walkthrough` and `empirical_local_bundle`), and Portal P1 Public Result Manifest Preview modal (local sanitized JSON copy/download, never auto-published) |
| `/reviews` | Cross-project human review and approval queue |
| `/inputs` | Pinned SHA-256 source verification (CAMELS-KR + Variable-Stars prepared development & reserved digests), observation coverage charts, reserved holdout indicators, linked studies and project dataset manifests |
| `/runs` | Cross-project analysis and agent run telemetry, status/cost tracking and role quotas |
| `/activity` | Append-only cross-project immutable audit log |
| `/settings` | Local operator identity, private storage details, Provider & Budget Configuration (`endpoint_url` presets, `allow_remote`, `default_model`, call budgets, timeout, `api_key_env` name only — never secret values), manual endpoint health & model discovery probe, Offline Safeguards Evaluation Harness (`POST /api/v1/evaluation/run`, 12 deterministic checks), and permitted domain registry overview |
| Global (`Ctrl+K` / `⌘K`) | Keyboard-accessible Quick Search & Command Palette to jump across projects, candidate briefs, Discovery 2.0 tabs, routes, language, and Light/Dark theme |
| `GET /api/v1/health`, `GET /api/v1/lab`, `GET /api/v1/workspace`, `GET /api/v1/reviews`, `GET /api/v1/activity`, `GET /api/v1/domains`, `GET /api/v1/settings/provider` | Health, operational metadata + CSRF session token + domain registry + provider settings + variable-stars prepared digests, portfolio snapshot, review queue, audit stream, domain registry, and provider settings |
| `GET /api/v1/projects`, `GET /api/v1/projects/{id}`, `GET /api/v1/projects/{id}/workbench`, `GET /api/v1/projects/{id}/records[/{record_id}]` | Paginated projects, complete workbench + provenance DAG projection (including claims, reproductions, reserved evaluations and reserved evaluation action) and scoped immutable records |
| `GET /api/v1/discovery`, `GET /api/v1/metadata/{domain}`, `GET /api/v1/papers`, `GET /api/v1/papers/{id}`, `GET /api/v1/discovery/synthesized` | Versioned bundled candidates (`?enriched=1` includes bilingual copy and triage history), offline Crossref cache, offline arXiv snapshot history, and stored synthesized LLM proposals + runs |
| `POST /api/v1/domains`, `POST /api/v1/papers/search`, `POST /api/v1/discovery/synthesize`, `POST /api/v1/discovery/synthesized/{id}/{triage,accept}`, `POST /api/v1/settings/provider`, `POST /api/v1/evaluation/run`, `POST /api/v1/interchange/import-brief`, `POST /api/v1/projects`, `POST /api/v1/discovery/{id}/{triage,accept}`, `POST /api/v1/projects/{id}/{submit,decide,revise,analyze,reproductions,suggest,approve-export,export,public-manifest}`, `POST /api/v1/metadata/{domain}/refresh` | Loopback-only, CSRF-guarded, revision-checked local operator mutations and data-only interchange helpers |

List API responses contain `items` and `nextCursor`. Pass the returned ID as `cursor` with the same filters, and use `limit=1..100` (default 25). An empty or last page has a null next cursor. Project order is by ID, records follow immutable insertion order and discovery follows feasibility rank and ID. Each request reads a fresh snapshot; different pages can observe intervening writes. The local adapter materializes the relevant list before slicing. Move pagination into SQL for larger studies. Project history pages show 25 entries at a time.

The project detail derives L0 from a proposed study and L1 from current human acceptance of its literature and protocol. A current illustrative protocol or synthetic artifact instead displays **Illustrative · synthetic workflow** (DEMO) and can never advance to L3. For the CAMELS-KR pilot, human acceptance of the current development computation at G4 displays L2 with independent evaluation pending, or L2 with **Reserved-basin evaluation recorded** once a single confirmed reserved-gauge holdout evaluation succeeds (with any cross-project lab prior uses disclosed). Recording a `reproduced` report on independent data for the accepted empirical analysis run advances the level to **Independently reproduced (L3)** (noting any conflicting reproductions alongside it). Run details show paired development days, measured units and both MAEs. Reopening a stage recomputes this label from the surviving approvals.

A project with missing fees or an outstanding provider reservation displays **Unknown** (never `$0`). The runs filter distinguishes a reserved attempt from a terminal receipt. A stale response is labeled discarded. Token usage and elapsed time come from the receipt when available. A recorded offline mock fee is USD 0. A fixture run shows synthetic metrics with conspicuous **SYNTHETIC DEMO** labeling, including inside side-by-side run comparisons, and a model suggestion records the selected role and model. A project retains historical, unsuccessful and superseded records across revisions. Its stage, outcome and local export decision are distinct fields. Multi-user hosting, remote authentication, live billing and external submission remain planned/out of scope.

Frontend unit tests use Vitest + Testing Library (jsdom): run `npm --prefix apps/dashboard/web test`. ODS design tokens are generated, never hand-edited: `python3 scripts/build_tokens.py` writes `apps/dashboard/web/src/styles/tokens.css` and `apps/portal/tokens.css` from `design/tokens.json`, and `python3 scripts/build_tokens.py --check` fails on any WCAG contrast-contract violation or generated-file drift. Self-hosted OFL-1.1 webfonts live in `apps/dashboard/web/public/fonts/` (see `LICENSE.txt` there) and ship as `apps/dashboard/static/fonts/`; no CDN font is ever loaded.

Run `python3 -m unittest -v tests.test_dashboard` for HTTP, storage and HTML contract tests. The TCP integration case requires a local loopback socket. For full real-Chromium E2E verification, run `python3 -m tests.browser_smoke`. It launches an isolated server backed by `TemporaryDirectory()` on an ephemeral loopback port (`0`), checks zero horizontal overflow and zero console/page errors at 360, 768, 1024 and 1440 pixels in both Korean/English and Light/Dark themes, and executes interactive flows covering study creation with sequential modal typing, truthful `Unknown` provider cost display, G1–G6 template submission and gate approvals, legacy null-claim and multi-claim G6 submission + Claim-Evidence Review Table, live reproduction report submission (`POST /api/v1/projects/{id}/reproductions`), Run Compare (analysis + provider runs), Provenance Graph zoom and table views, RecordDrawer, 409 stale-revision conflict recovery, Discovery + Crossref cache, Reviews, Inputs, Runs, Audit Log, Settings, and the `Ctrl+K` Command Palette.

## Operating several studies

The home screen belongs to the investigator. The unit of progress is a project, identified by its journal ID. A row can represent any supported research topic. Candidate selection, declared data, verified local bytes, a method run, an AI suggestion and a human decision have distinct records. Each next action links to the corresponding candidate, project or input. Multiple studies can use one source. The source registry currently verifies the CAMELS-KR development member. New domains need review and new readers or executors need separately tested contracts. Any project's submitted dataset manifest is visible even without a source adapter.

| Investigator question | How to inspect or act |
| --- | --- |
| Which question should I pursue? | Use Discovery to inspect sources and evaluation design and record personal triage (Accept / Defer / Decline) directly in the UI or via CLI. A custom question can start in Projects. |
| What can proceed and who needs to decide? | The home queue derives actions from the current stage, status, method availability and triage. Each project shows its G1–G7 path and the current stage. |
| What did an agent actually do? | Open Runs, then the receipt. Roles can assist on the hypothesis, data, manuscript and review stages. A reservation awaiting a receipt has unknown outcome. A mock receipt is identified by its provider. The analysis runner is tracked separately. |
| What supports the finding? | Inspect linked inputs, manifest, method, run, metric units, reserved-basin evaluations, reproduction reports, and claim-evidence links. The uncoupled observation file can be ready before a project is registered. |
| Is the result public? | Review and local export authorization each have their own journal events. Both `synthetic_software_walkthrough` and `empirical_local_bundle` support human-approved local export after G1–G7 acceptance. Local export is not publication or peer review; public listing, external review and submission remain separate manual processes. |

Both sites open in Korean. The local React control room accepts `?lang=en` or `?lang=ko` and persists language and Light/Dark theme locally in the browser. The journal's free text, citations, identifiers and downloaded records keep their original content. Existing JSON API contracts retain their machine identifiers. The public portal is built from the released candidate catalogue only.

The design target is an independent investigator supervising many studies while agents perform the bulk of research work. The home puts decisions and their subject side by side with actual activity. Its stage counts link to every study at that stage, across all supported domains. An operator can follow a project to its frozen protocol or return from an attempt to the project that requested it. No percentage of autonomous work is estimated from the number of completed stages.

| Research task | Available now | Planned operator experience |
| --- | --- | --- |
| Select a question | Compare candidate sources and proposed evaluation, record triage and open a study in the dashboard or CLI, or register a custom question | Review agent-proposed shortlists with the supporting sources |
| Develop a hypothesis and test | Request one of the supported role suggestions, submit and review a versioned protocol and dataset, invoke an eligible isolated method (and single-use confirmed reserved-basin evaluation for CAMELS-KR), and compare runs side-by-side in the workbench | Delegate a bounded sequence of eligible tasks, inspect the active assignment and intervene on failure or at a human gate |
| Interpret and release | Trace multi-claim manuscript entries, independent reproduction reports (L3), reserved-basin evaluations and human decisions; approve and export local bundles (`synthetic_software_walkthrough` or `empirical_local_bundle`) | Review external peer acknowledgments and licensing together before authorizing a specific public release |

File status and SQLite state are read independently. A preparation adapter verifies the current local bytes and may reuse a successful inventory for identical bytes. The reserved evaluation file is never an input to this overview. Historical analysis counts follow the data artifact referenced by each run, even after a study is revised. An unresolved reference gives an unknown count. The read projection uses the current schema and requires no data migration. Reading a page does not invoke a model, score a method, approve research or publish a result.

Run `python3 -m unittest tests.test_workspace tests.test_dashboard tests.test_dashboard_languages tests.test_portal_languages` and `python3 -m tests.browser_smoke` for the bilingual portfolio and keyboard navigation checks.

### ODS v1.0 architecture and verification

**Status:** implemented for the dashboard and portal (Phases 0–4, `oal-qbo.1`–`oal-qbo.10`). The Phase 4 cross-review audit (`oal-qbo.11`) is still pending. `DESIGN.md` is the source of truth; this section only says where each piece lives and how to verify it.

- **Tokens:** `design/tokens.json` → `scripts/build_tokens.py` generates `apps/dashboard/web/src/styles/tokens.css` (semantic `--bg-*`, `--fg-*`, `--intent-*`, `--viz-*` tokens plus Tailwind `@theme`) and `apps/portal/tokens.css` (`--portal-*`). Both files are committed. `--check` fails on drift or on any Light/Dark WCAG contrast contract below its minimum.
- **Dashboard:** screens are composed from the 28 primitives in `apps/dashboard/web/src/design-system/`. Fonts are self-hosted under `/fonts/`, and the server CSP is `'self'`.
- **Portal:** `apps/portal/portal.css` starts with `@import "./tokens.css";` and takes every colour, font stack, radius and spacing step from `--portal-*` tokens (Editorial Copper cover, Warm Archival Stone paper, KO/EN serif headings, `keep-all`, 44px touch targets, Light/Dark parity). `apps.portal.build` writes `tokens.css` and `portal.css` to the output directory, byte-for-byte identical to their sources.
- **Governance lint:** `scripts/check_design_tokens.py` (stdlib only) scans `apps/dashboard/web/src/`, `apps/dashboard/web/index.html` and `apps/portal/portal.css`. It rejects:
  - raw Tailwind palette classes, including `ring-offset-*`;
  - raw hex colours;
  - type below 12px: `text-[…]` classes, multi-line CSS `font-size`/`font`, and JSX `fontSize`;
  - known CDN hosts, and any non-loopback remote URL in CSS `url()`/`@import` or HTML `<link>`/`<script>`;
  - governed modules over 400 lines;
  - a portal stylesheet without an active (uncommented) token import.

  It fails closed when a required path is missing or a symlink appears in the scanned tree. Generated token/font CSS and tests are excluded. Use `--root PATH` to lint another checkout.
- **Browser audit:** `tests/browser_smoke.py` step 10 checks in real Chromium that the skip link lands on `<main id="main-content">`, that the New Study dialog (`role="dialog"`, `aria-modal="true"`) moves Tab focus across at least two of its own controls, keeps Tab and Shift+Tab inside, and returns focus to its opener on Escape, that at least one visible text node is measured and none renders below exactly 12px on `/` and `/discover`, and that targets meet 36px in both width and height on desktop (compact `size="sm"` buttons only have to meet WCAG 2.5.8's 24px; that is an open deviation from DESIGN.md §1.5, see §6) and 44px under an emulated coarse pointer at 360px. It also checks that the whole walkthrough sends no browser request outside loopback.
- **CI:** the extra CI steps are a HumanGate proposal in `docs/ODS_CI_PATCH_PROPOSAL.md`. `harness.yaml` and `.github/workflows/**` are protected.

Verify:

```sh
python3 scripts/build_tokens.py --check
python3 scripts/check_design_tokens.py
python3 -m unittest tests/test_design_tokens_lint.py tests/test_tokens_build.py tests/test_interchange.py tests/test_discovery.py
npm --prefix apps/dashboard/web test && npm --prefix apps/dashboard/web run typecheck
python3 -m tests.browser_smoke
```

### Interface references

- MLflow groups runs by experiment and links each run to the evidence it logged. The workspace gives each attempt a study, status and direct link to the original receipt. [MLflow Tracking](https://mlflow.org/docs/latest/tracking/)
- Galaxy keeps analysis history and lets the investigator return to individual datasets. The project view follows that pattern with dated records and links to the exact version of the inputs used. [Galaxy history guide](https://training.galaxyproject.org/training-material/topics/galaxy-interface/tutorials/history/tutorial.html)
- Zenodo provides separate destinations for browsing curated communities and checking one's own work or requests. Here, visitors browse released questions on the portal, while the local researcher sees next decisions and private project history in the workspace. [Navigating Zenodo](https://help.zenodo.org/docs/get-started/navigating-zenodo/)

## Longer-term specification

The sections below describe the broader planned control room. The table above lists the available routes.

Open Agentic Lab's dashboard is an operator's research notebook and observatory. Its purpose is to make a lab's work understandable, reproducible, and reviewable, not to present generated text as scientific findings. It should work equally well for one self-hosting researcher or a small team using the same lab instance.

## 1. Product principles

- Evidence first: every scientific claim visibly identifies its supporting, contradictory, or insufficient evidence. A generated summary is never a source of truth.
- Decisions, not just activity: show what a run attempted, which evidence was produced, why a gate passed or failed, and what action is required next.
- Truthful status: distinguish curated examples, simulated/demo data, real observations, synthetic data, hypotheses, independently reproduced results, and externally reviewed results. Never infer external publication or scientific validity from a completed agent run.
- Human control: operators initiate bounded research stages and explicitly review proposed data, experiments, and local release packages. External submission is a human-owned activity outside the dashboard.
- Bounded scope: support explicitly approved, non-sensitive empirical research domains and reviewed questions. Discovery or free-text inputs cannot silently expand permitted tools, sources, or domains.
- Private by default: public source code is not public lab data. Reports, records, attachments, and provider credentials stay inside the lab instance unless an operator expressly releases a curated package through their own external workflow.

## 2. Information architecture

| Navigation | Route | Purpose |
| --- | --- | --- |
| Overview | `/` | Live portfolio, operational health, next decisions |
| Discover | `/discover` | Research opportunities, source-backed gaps, feasibility triage |
| Projects | `/projects` | Research registry and progress across the lab |
| Project overview | `/projects/:id` | Current question, hypotheses, validation level, timeline |
| Evidence | `/projects/:id/evidence` | Evidence graph, claim lineage, searchable artifacts |
| Runs | `/projects/:id/runs` | Agent runs, experiment versions, logs, expenditure |
| Manuscript | `/projects/:id/manuscript` | Versioned local manuscript and evidence coverage |
| Reviews | `/reviews` | Pending proposals, objections, gate decisions, release readiness |
| Activity | `/activity` | Append-only event and decision log |
| Settings | `/settings` | Lab identity, configured domains, models, budget, storage and export |

Global navigation includes the lab name, active environment (local demo / connected provider / read-only), a project search, a pending-decision badge and identity/role indicator. A project selector is retained in the project-scoped views. Browser history should preserve filters, project selection, and active tab.

## 3. Overview

The desktop layout uses a persistent narrow navigation rail and a 12-column main grid. The main content consists of:

1. **State strip:** active projects, queued proposals, pending approvals, unresolved review findings, spend this period (only when known), and service connectivity. Counts link to matching filtered views. Clearly label scope and time window.
2. **Research portfolio:** each project shows title, permitted domain, current stage, latest verified date, evidence level, next blocked decision, and data type. Stalled, failed, active, and completed are different states; stage completion is not scientific success.
3. **Attention queue:** experiments awaiting approval, data validation errors, exhausted budgets, review objections, and manuscript evidence gaps. Each item links to its exact context.
4. **Recent activity:** newest events from the persisted log, with timestamp, project, actor type, outcome and artifact references.
5. **Research opportunities:** a small set of untriaged candidate gaps with a source and feasibility score. A score ranks candidates by project fit, not likelihood of discovery or truth.

The overview must not show artificially populated KPI values during first run. Instead, offer a clearly labeled guided example and an opportunity selection action. Connected services cannot appear healthy until a real health check has succeeded. Unknown spend is `Unknown`, not `$0`.

```mermaid
flowchart TB
    A[Overview] --> B[Opportunity triage]
    A --> C[Project workbench]
    A --> D[Review queue]
    A --> E[Run activity]
    B --> C
    C --> D
    E --> C
    D --> C
```

## 4. Discovery explorer

The explorer surfaces reviewable suggestions supported by actual paper metadata and source excerpts. A candidate is not a verified open conjecture. Its record contains the source's claim of a gap, when the source was retrieved, the data or measurement needed to test it, and whether a researcher has independently checked that later work has not closed the gap.

### Layout and actions

- Top filter bar: enabled domain, keyword against the loaded collection, date range, data accessibility, validation feasibility, and triage state. The search box filters candidate records; it does not give arbitrary external tools to an agent.
- Two-pane desktop view: ranked list on the left, selected candidate detail on the right. A mobile candidate opens as its own accessible view.
- Candidate card: title, domain, research question, original paper/source link, data source and its availability status, feasible validation method, a short risks/limitations note, date, and triage status.
- Candidate detail: five-dimensional score breakdown (data access, validation, research gap, scope, resource fit); each dimension shows its rubric and evidence, not an unqualified AI judgment.
- Actions: `Save for review`, `Reject with reason`, `Create project`, and `Refresh sources`. Creating a project records the reviewed question and selected source versions. Refresh fetches only permitted public metadata within a configured request/time budget.
- Show discovery mode and freshness at all times: curated catalog, metadata search, or stale/offline. A source fetch failure leaves the last successful snapshot visible and labeled stale.

### Candidate lifecycle

`unreviewed → shortlisted → researcher_checked → accepted` or `rejected` (with reasons). A researcher check is distinct from a search query returning zero results. An accepted candidate is an appropriate scope for pilot research, not a guarantee of novelty.

## 5. Project workbench

The project header contains a stable project ID, a versioned research question, domain, owner, validation level, data and provider mode, latest revision, and primary next action. The header remains useful even when no analysis has run.

The workbench displays four sections below it:

- **Research timeline:** stage cards for investigation, hypothesis formulation, data provenance, analysis, validation, writing, and review. Each card shows actor, timestamps, artifact count, prerequisite gate status, and required decision. The implementation must use the lifecycle schema exposed by the engine rather than hard-code divergent transition rules in the UI.
- **Hypotheses and experiments:** one row per versioned hypothesis, its proposed test, expected observation, disconfirming condition, confounders, change history, and experiment/results references. Failed hypotheses remain visible. Multiple experiments can test a hypothesis without overwriting previous results.
- **Next actions:** a primary action opens a stage proposal or an existing artifact. A run is not launched by visiting a page; the operator initiates an approved, bounded operation. Display run estimates, the model and allowed resources before action. If prerequisites are missing, show them as actionable blockers instead of a disabled control with no explanation.
- **Artifact summary:** latest evidence, data manifest, planned methods, results, objections, and draft manuscript. Each links to a specific immutable version, not just the newest version.

The proposed stage IDs and canonical gate labels correspond to the engine protocol:

| Stage ID | Display label / gate |
| --- | --- |
| `literature` | Literature and relevance / G1 |
| `hypothesis` | Registered research protocol / G2 |
| `data` | Dataset provenance and holdout freeze / G3 |
| `analysis` | Reproducible measurements / G4 |
| `validation` | Independent validation and limitations / G5 |
| `manuscript` | Claim and manuscript traceability / G6 |
| `review` | Human decision and local export eligibility / G7 |
| `ready` | Local draft complete, not published |

Project decision state is separate: `draft`, `review_pending`, `approved` (local export only), `changes_requested`, `paused`, or `rejected`. The `stage` field identifies the next active step, not a completion count. Advisory UI labels must not override `allowedActions` or gate results computed by the engine.

### Two independent status axes

The stage axis tracks work done. The evidence axis tracks the strength of the result:

| Evidence label | Display condition |
| --- | --- |
| Proposed | Question or hypothesis only |
| Context checked | Researcher-confirmed literature and data availability checks |
| Initial result | Actual, traceable observations or experiment supporting a result |
| Reproduced | Independent data/process replication with documented result |
| Externally assessed | Independently supplied, verified review acknowledgment or reference |

A demo or generated synthetic dataset always carries its own conspicuous tag. A simulated result remains a simulated result, including in exported documents. These UI labels are proposed descriptions; use the engine's canonical validation protocol and distinguish reproduction of software from replication of the scientific claim.

## 6. Evidence graph and artifact browser

The evidence view is a provenance navigator. It follows typed references from question to hypothesis, experiments, dataset versions, results, and claim-level evidence. It also records contrary evidence, null results, and source corrections.

```mermaid
flowchart TD
    Q[Research question] --> H[Hypothesis v2]
    H --> X[Experiment v1]
    D[Dataset manifest] --> X
    X --> R[Result]
    R --> E[Evidence record]
    E --> C[Manuscript claim]
    V[Review finding] --> C
```

Use graph and table views of the same provenance data. A keyboard-accessible artifact table is the default on small screens and a first-class alternative to the graph on desktop. Relationship labels must distinguish `supports`, `contradicts`, `qualifies`, `derived_from`, `tests`, and `reviewed_by` rather than using unlabeled edges.

Each artifact detail displays:

- Stable identifier, type, version, immutable digest, timestamp, originating run and actor.
- Source title/identifier, retrieval date, verified license or unknown license, and source URI where appropriate.
- Observational / experimental / model-derived / synthetic / demo designation; dataset partitions and holdout status if applicable.
- Preview, accessible table or locally generated plot, parents and downstream users, and machine-readable metadata download if permitted.
- Verification status, any unresolved objections, and a clear reason why an artifact cannot currently be used as support for a claim.

Do not render externally supplied HTML as executable content. Display generated Markdown as escaped text or through a strictly sanitized renderer. Never automatically open an external URI, retrieve a new source or execute content because an artifact is viewed. Do not show provider keys or raw sensitive data in previews or logs.

## 7. Run observability

The run page answers: what happened, what is happening, what did it cost, and can the outcome be reproduced?

### Run table

| Field | Meaning |
| --- | --- |
| Run ID | Stable identifier and reproducibility reference |
| Stage / role | Bounded task and responsible actor |
| Model / mode | Provider/model version or deterministic/offline operation |
| Status | Queued, running, blocked, succeeded, failed, canceled, budget exhausted |
| Duration | Started/ended times; elapsed time for running tasks |
| Tokens / usage | Actual reported input/output units; unknown if provider does not supply them |
| Estimated / actual cost | Distinct amounts, currency, metering source and timestamp |
| Inputs / outputs | Linked artifact IDs and versions |
| Prior run | A retry or revision links back instead of replacing the record |

Click a run for chronological events, stage inputs, approved tool permissions, structured outputs, execution environment, source/dataset versions, validation checks and errors. Long output is paginated/expandable and redacted before display. Do not expose private reasoning traces; show concise action and result summaries grounded in artifacts.

### Budget and controls

- Lab-level settings provide time, provider-call and spend limits. The run page shows remaining budget, which limit triggered a stop, and next steps. Unknown spend or a missing provider price must not be converted into fabricated actual cost.
- A retry requires a bounded stage request and preserves failed outputs and reason. A canceled or timed-out stage cannot commit a result after its cancellation is acknowledged.
- `Cancel` is available only if the backend can genuinely cancel/stop further effects; otherwise explain that an in-progress bounded request may finish. Do not invent fake progress percentages.
- Show actual model identifier where returned; never infer that an API model uses subscription credits. Configuration and API usage have separate cost implications.
- A model invocation cannot grant itself additional capabilities. No arbitrary shell, open-ended tools, unsafe domains, or external publishing credentials are exposed by the UI.

## 8. Review and approval queue

The review queue is a place for scoped operator decisions, not a blanket `Approve everything` button. Types include reviewed research question, source/data manifest, experimental protocol, disputed result, reproducibility check, individual claim, and local release-package readiness.

Every item shows its exact proposal/version, intended next action, validation checklist, contradictory findings, provenance, and who may decide. Decision actions are `Approve this revision`, `Request changes`, and `Reject`; consequential decisions require a reason and optimistic version check. Show whether the reviewer is a model, an automated deterministic check, or a human. A review by another model is not equivalent to external peer review.

### Claim review

The manuscript review table should be claim-centric:

| Field | Behavior |
| --- | --- |
| Claim | Quote exact versioned manuscript text |
| Claim type | Descriptive, predictive, causal, novelty or methodological |
| Evidence | Links to supporting and contradictory records |
| Coverage | Linked / missing / contradicted / insufficient |
| Limitations | Explicit uncertainty and confounding, not just a confidence score |
| Decision | Reviewer note, disposition and version |

A new claim revision invalidates approval of the earlier wording for that revision. A gate cannot be passed just by adding more model reviews. Null or inconclusive findings should be reviewable outcomes in their own right. Causal claims require stronger support than a correlation, and first-of-kind claims require a documented independent novelty check.

## 9. Manuscript and local release package

The manuscript page has a section outline, current immutable draft, version history, evidence coverage, source references, limitations, and unresolved review objections. Offer readable manuscript and claim-evidence views; the source text remains inspectable. Tables must identify real versus demo data and show units and sample exclusions.

When engine gates allow it, a researcher can create a **local** Markdown or reproducibility bundle. The package identifies the research version and manifest, exact dataset/license and source versions, approved analyses, results, limitations, review history, software/environment and AI-use disclosures. Missing items are visible and cannot be silently invented. Simulation or demo content remains labeled in the package.

Do not implement a single-click journal, repository, or social publishing workflow. External submission and its legal/ethical checks are independent human decisions. An external publication identifier can be recorded only if the operator verifies and supplies it. `Local release ready` is not `Published` or `Peer reviewed`.

## 10. Proposed API contracts

These are UI-facing DTOs, not a finalized backend schema. The engine owns transition rules, policy, and validation. Prefix versioned API routes (e.g. `/api/v1`) to allow backwards-compatible evolution. Lists accept bounded server-side pagination and return stable cursors; filter and sort parameters are explicit. Standard error object contains a code, safe message, recoverability and request ID. Use `409` for stale revisions, `422` for validation failures, and `403` for operations outside allowed roles or scope. Read access does not authorize a stage run.

### Resource endpoints

| Method | Proposed path | Contract |
| --- | --- | --- |
| GET | `/api/v1/lab` | `LabSummary`: identity, mode, service and quota status |
| GET | `/api/v1/discovery` | `Page<Candidate>`; permitted domain, metadata filters, freshness |
| POST | `/api/v1/discovery/refresh` | Bounded refresh for configured permitted domain; returns task reference |
| POST | `/api/v1/discovery/:id/triage` | Decision, note, candidate revision; returns updated candidate |
| GET | `/api/v1/projects` | `Page<ProjectSummary>` |
| POST | `/api/v1/projects` | Create from reviewed candidate ID/revision |
| GET | `/api/v1/projects/:id` | `ProjectDetail` |
| GET | `/api/v1/projects/:id/timeline` | `Page<StageRecord>` and canonical allowed actions |
| POST | `/api/v1/projects/:id/runs` | Initiate one approved stage; request and policy validated before any work |
| GET | `/api/v1/runs/:id` | `RunDetail`, actual costs, inputs and outputs |
| POST | `/api/v1/runs/:id/cancel` | Cancel request; idempotent where supported |
| GET | `/api/v1/projects/:id/artifacts` | `Page<Artifact>`; type/version filters |
| GET | `/api/v1/projects/:id/evidence` | `EvidenceGraph` with nodes and typed edges |
| GET | `/api/v1/projects/:id/manuscripts` | `Page<ManuscriptVersion>` |
| GET | `/api/v1/reviews` | `Page<ReviewItem>` by project, kind, status |
| POST | `/api/v1/reviews/:id/decisions` | Scoped decision on exact revision, with reason |
| GET | `/api/v1/events` | `Page<AuditEvent>`; time, actor and project filters |
| GET | `/api/v1/projects/:id/release-readiness` | Gate checklist with blocker reasons |
| POST | `/api/v1/projects/:id/local-release` | Generate permitted local package from approved revision; never external submission |

### Core DTOs (illustrative TypeScript, not production code)

```ts
type Page<T> = { items: T[]; nextCursor: string | null; asOf: string };
type Ref = { id: string; version: number; digest?: string };
type Actor = { id: string; kind: 'human' | 'model' | 'deterministic'; displayName: string };
type Money = { amount: number; currency: string; source: string; estimated: boolean } | null;
type Candidate = {
  id: string; version: number; title: string; domain: string; question: string;
  sourceRefs: Ref[]; datasetRefs: Ref[]; noveltyStatus: string;
  validationPlan: string; limitations: string[]; feasibility: Record<string, number>;
  triageStatus: string; refreshedAt: string | null;
};
type ProjectSummary = {
  id: string; revision: number; title: string; domain: string; stage: string;
  validationLabel: string; status: string; datasetKind: string | null;
  nextDecision: string | null; updatedAt: string;
};
type StageRecord = {
  id: string; projectId: string; stage: string; status: string;
  prerequisites: { label: string; satisfied: boolean; reason?: string }[];
  runRefs: Ref[]; outputs: Ref[]; allowedActions: string[];
};
type Artifact = {
  ref: Ref; projectId: string; kind: string; title: string;
  dataKind: 'observed' | 'experimental' | 'model-derived' | 'synthetic' | 'demo' | 'not-data';
  createdAt: string; actor: Actor; parentRefs: Ref[]; sourceRefs: Ref[];
  license: string | null; verificationStatus: string; runId: string | null;
};
type RunDetail = {
  id: string; projectId: string; stage: string; role: string; status: string;
  provider: string | null; model: string | null; startedAt: string | null;
  finishedAt: string | null; inputTokens: number | null; outputTokens: number | null;
  estimate: Money; actual: Money; inputs: Ref[]; outputs: Ref[]; checks: Ref[];
  errorCode: string | null; retryOf: string | null;
};
type EvidenceGraph = {
  nodes: Artifact[];
  edges: { from: Ref; to: Ref; relation: string; basis: Ref[] }[];
};
type ReviewItem = {
  id: string; revision: number; projectId: string; kind: string;
  subject: Ref; reviewer: Actor; status: string;
  findings: Ref[]; allowedDecisions: string[];
};
type AuditEvent = {
  id: string; timestamp: string; actor: Actor; projectId: string | null;
  runId: string | null; eventType: string; subjectRefs: Ref[];
  outcome: string; safeSummary: string;
};
```

### State synchronization

- REST snapshots are sufficient for the first working dashboard. Poll running records at a modest bounded interval; pause polling when hidden. A future server-sent event stream can replace polling with cursor-based recovery and deduplication.
- Mutation requests include expected revision and a client request ID. Stage creation and approval decision requests should be idempotent on duplicate submission. The server returns current state after completion or a `409` on conflict; the UI reloads before allowing the operator to retry a changed action.
- Cache read-only data for navigation. A stale cached snapshot is labeled as such. Disable state-changing requests during loss of connectivity; never fake successful approval or experiment completion using client-side optimistic state.

## 11. Visual and accessibility requirements

The visual language should resemble a scientific instrument panel: quiet neutral backgrounds, restrained accent colors, high contrast, precise data typography, plain-language labels, and visible state changes. The design must not resemble a consumer social activity feed or rely on decorative animated metrics.

- **Desktop (>= 1200 px):** vertical rail (roughly 220 px), 12-column workspace, optional inspector pane. Project timeline and artifact/review details can coexist.
- **Tablet (768–1199 px):** compact rail, 8-column workspace, stacked inspector, no horizontal scrolling for core actions.
- **Mobile (< 768 px):** navigation drawer or bottom navigation, 4-column workspace, stacked cards and detail views, scrollable tables with accessible summaries. Fixed controls must not cover data or focus targets.
- Text labels accompany every state color; status symbols and icon-only controls need meaningful accessible names. Make focus order logical, focus styles visible, and dialogs modal with return focus. Support reduced motion and dark/light preference.
- Charts must include axis units, legends, time window, sample size and non-visual data alternatives. Avoid dual y-axes or misleading truncated axes for performance metrics. Show confidence/coverage where calculated, and clearly state when absent.
- Use actual semantic headings, table headers, fieldsets, buttons and labels. Announce user-triggered status changes with appropriately scoped live regions; do not continuously announce background telemetry.
- Target WCAG 2.2 AA contrast and keyboard operation; test keyboard-only operation and responsive layouts at 360, 768, 1024 and 1440 pixels.

## 12. Empty, loading and failure states

| Condition | Display and recovery |
| --- | --- |
| New lab | Intentional empty overview with zero verified records, setup checklist, curated example labeled demo |
| No eligible opportunities | Show active filters, last refresh, scope and reset action |
| No model/configuration | Honest offline mode and setup instructions; no fake agent output |
| No measured data | Dataset/source prerequisites; no verified scientific conclusion |
| Missing access or license | Clear blocked state, source reference and required operator action |
| Loading | Skeleton or accessible loading message instead of fake numbers |
| Provider/query failure | Safe error, time and request ID; keep last valid snapshot with stale label |
| Run interrupted | Last committed stage/result and retry instructions; no partial result marked complete |
| Review rejected | Review reason and required revision; preserve original artifacts |
| Stale decision revision | Comparison of current versus old revision; require refresh |
| Budget exhausted | Show actual limiting resource; preserve artifacts and await operator decision |
| Forbidden action | Explain allowed scope without offering bypass or escalation of unapproved capabilities |

## 13. Milestones and acceptance tests

**Milestone A — Read-only lab observatory:** real project, candidate, stage, artifact and event views; empty state, filters, responsive and accessible navigation; reliable lab mode indicator. No model execution.

**Milestone B — Bounded workbench:** operator-initiated permitted stage requests, persistent run state, actual provider/config status, artifact/version and provenance links; error recovery and documented budget limitations.

**Milestone C — Scientific quality gates:** typed evidence links, claim review, approval revision checks, distinction between real and demo evidence, local release-readiness report and export. No automatic external publishing.

**Milestone D — Small-team use:** authorized reviewer/observer roles, project-level access, audit retention, configurable trusted source adapters and reproducibility packaging. Treat this as an explicit extension, not a promise of current capabilities.

Acceptance scenarios:

1. A fresh installation displays an honest empty lab. Selecting a reviewed, permitted example shows its source and validation plan.
2. A candidate's source retrieval fails; the dashboard preserves the previous snapshot and correctly reports stale data.
3. A run fails or exceeds a bound; the UI shows the failure and unchanged validated stage, records the reason and prevents silent automatic retries.
4. A test finds null or contradictory evidence; the project and manuscript display that outcome without converting it to a success claim.
5. Demo data is attached; it remains distinct in overview, result plots, evidence, reviews, and any local export.
6. Two reviewers open the same revision; a later stale approval is rejected and does not overwrite the current decision.
7. A manuscript revision changes a previously approved claim. The UI exposes the invalidated approval and requests review of the new revision.
8. The operator navigates runs, artifacts and reviews using a keyboard at mobile and desktop widths; no critical function relies on an inaccessible diagram.

## 14. Open-source versus personal lab

The repository supplies the common dashboard shell, schemas, fixtures, documentation, design tokens and safe defaults. Each lab instance supplies its own identity, approved research domains and candidates, model/provider configuration, storage location, budget, and operator roles. Runtime data and credentials are excluded from Git. Fork only if customizing the software; for ordinary use, cloning or deploying the upstream releases with private local configuration is sufficient and simpler to update.

Do not ship personal lab research or credentials with the upstream repository. A separately maintained personal configuration/publication repository may be used for explicitly selected public artifacts. Upstream contributions should consist of code, tests, documentation and non-sensitive sample fixtures, not someone else's private research records.

