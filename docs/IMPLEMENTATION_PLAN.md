# Delivery plan

Each row has an observable exit criterion. Finish a row's prerequisites before enabling the associated operation. The maintainers can build the public catalogue independently of lab execution. The original product documents describe the longer-term design.

| Order | Deliverable | Verification required to graduate |
| --- | --- | --- |
| 0 | Local configuration, project manifest, CLI bootstrap, read-only health, architecture decisions | Start in a fresh private directory without installing dependencies or supplying keys. Run health and offline checks. |
| 1a | Transactional project snapshots, versioned artifacts, decisions, idempotency and migrations | Restart, detect future schemas, replay exact requests, reject payload collisions and competing stale writes, and roll back partial mutations. |
| 1b | Human-gated workflow, append-only lineage and revision handling | G1–G7 require the correct current inputs. Reject missing or stale inputs. Preserve negative decisions and rework history. No empirical promotion of suggestions or fixtures. |
| 1c | Manifested synthetic comparison against a fixed baseline | Verify input and method identity, expected metrics, repeatability and synthetic labels. Record attributable outputs without external execution. |
| 2 | Local observatory and revision-bound local draft export | Trace a stored project through decisions, inputs and metrics; verify refused early export, current human approval, honest empty states and unknown costs. |
| 3 | Offline candidate intake, then operator-triggered bounded scholarly search | Preserve exact source snapshots, compute documented ranking and require triage. Before live search, test permissions, cache freshness, duplicate keys and error recovery. |
| 4 | Provider-neutral reviewed roles and explicit local inference, then opt-in paid adapters | Test offline suggestions, model identity, input scope, budget and failure persistence. Before paid calls, test atomic reservations, cancellation and safe retries. |
| 5 | Claims, replication, scientific execution and two observational pilots | Separate held-out data and tuning, review data licenses, and have another investigator rerun frozen methods. Record negative results. Require source-backed claims and an explicit release decision. |
| P0 / P1 / P2 | Static catalogue, then data-only interchange and reviewed real results | Filter versioned candidate briefs, verify zero fictional results. Review privacy, rights and moderation before accepting any public result. Record external review and publication only from verified references. |

The first implementation prioritizes local foundations and a reproducible walkthrough. A pilot cannot graduate by running the bundled synthetic rows. Evidence of independent replication, rights clearance and external expert review must come from the people and datasets involved.

## Current implementation and verification

| Milestone | Available in this working tree | Reproducible check |
| --- | --- | --- |
| 0 and 1a | Offline bootstrap, SQLite migrations, private project snapshots and immutable records. Assumptions are recorded in ADR 0001. | `python3 -m unittest tests.test_store tests.test_cli_integration` |
| 1b and 1c | G1–G7, versioned human decisions, rework, fixed synthetic input manifest, isolated deterministic method and errors retained in history | `python3 -m unittest tests.test_workflow tests.test_fixture` |
| 2, interactive control room and release slice | React + TypeScript + Tailwind CSS bilingual (KO/EN), light/dark local control room served by the Python loopback API ([ADR 0004](decisions/0004-interactive-dashboard.md)). Includes workspace overview, 2-pane discovery + Crossref cache, interactive G1–G7 project workbench with CSRF-guarded local mutations, SVG provenance DAG + accessible table, metric comparison charts, cross-project review queue, audit log, digest-bound local export and independent software rerun. | `make check && make lint && (cd apps/dashboard/web && npm run typecheck)` |
| 3, bounded intake | Five versioned candidate briefs, private accept/defer/decline history and one operator-triggered Crossref metadata page per request | `python3 -m unittest tests.test_discovery tests.test_metadata` with synthetic HTTP responses |
| 4, bounded assistance | Four manually initiated roles, mock and optional llama.cpp inference, per-project and per-role limits, idempotent reservations and recorded outcomes | `python3 -m unittest tests.test_providers tests.test_local_provider`; see [role contracts](AGENT_ROLES.md) for local inference |
| P0 | Korean and English static portal with an introduction, five public candidate briefs, field navigation, JSON downloads and an empty results index | `python3 -m unittest tests.test_discovery tests.test_portal_languages` and `python3 -m apps.portal /tmp/oal-catalogue-v1` in a new directory |
| 5, first observational slice | [CAMELS-KR](CAMELS_KR_PILOT.md) development-gauge preparation and human-gated monthly/pooled median comparison. Independent evaluation, reproduction, claims and P1/P2 remain open. | `python3 -m unittest tests.test_camels_worker tests.test_camels_pilot`. Check actual source bytes and coverage with `camels-prepare`. Graduation requires a researcher-reviewed result and an independent rerun. |

## Next implementation order

1. **Highest priority — investigator review of the first pilot.** The CAMELS-KR development file, metric, method and reserved basin are specified. Review the proposed study, source and data rights at G1–G3 before the operator executes the method.
2. **Highest priority — reproducible empirical evidence.** Obtain an actual development run and investigator review. Add a separately authorized evaluation route, claim-level evidence and counter-evidence, and an independently supplied reproduction report. Validate failures, missing observations, leakage and a negative outcome end to end.
3. **Next — operator workflow.** Add task leasing, explicit stop/retry semantics, run comparison and operation-specific dashboard writes. Validate authentication, request origin and concurrent review before enabling web mutations. A live model evaluation needs a pinned local model, verified reference inputs, error and cost measurements.
4. **Next — interchange.** Version the public problem-brief importer and a field-allowlisted result manifest. Test correction, removal, rights clearance and manual PR moderation using public-only sample metadata. Keep the second pilot independent of the first.
5. **Later — extension.** Introduce a second provider or storage adapter only against tested interfaces. Shared hosting, publication connectors and permissioned multi-user review each require separate design decisions.

## Previous sandbox verification, 2026-11-28

Tested the working tree based on Git revision `ce4f45f` with CPython 3.11.5 and 3.12.3 on Linux. Each run discovered 72 cases, passed 71 and skipped the real loopback TCP test because the development sandbox denies socket creation. The HTTP handler tests exercised real request and response bytes in memory. The optional browser suite requires Chromium and a TCP-capable host; the GitHub Actions workflow includes that job. Browser rendering was not verified in this environment.

`make check` and `make lint` passed. A source-built wheel installed into an empty virtual environment also passed project creation, offline discovery/cache, static portal build and isolated computation checks outside the source tree. The synthetic calculation yielded MAE 0.7 for the candidate and 1.7 for the baseline over ten invented rows. End-to-end CLI tests exported the approved records and reran the bundled method. Crossref and llama.cpp integration tests used controlled responses. Actual service availability, model quality and real observational reproducibility require separate validation.

## Workstation verification, 2026-11-28

The checkout remained on `main` at `ce4f45f` with the previous session's tracked and untracked changes. Before the pilot, both CPython 3.11.5 and 3.12.3 passed all 72 tests, including live loopback HTTP. With the pilot, `make check` and `make check PYTHON=/usr/bin/python3.12` each passed all 86 tests with zero skips. `make lint` passed. With a matching Chromium binary supplied through `PLAYWRIGHT_BROWSERS_PATH`, `python3 -m tests.browser_smoke` passed at 360, 768, 1024 and 1440 pixels. The running dashboard also served the expected health JSON, project overview HTML and hydrology discovery page on port 8766.

Using the pinned CAMELS-KR v1.1 development member, the installed CLI and the checkout both verified source identity and measured coverage. The source CSV and private journal are outside the checkout. Only the unscored inventory was run on real observations. The paired MAE implementation, gate checks, failure/retry behavior and result display were tested on invented measurements in disposable labs. The reserved gauge was not opened. Study approval, actual development scores and independent evaluation and reproduction remain pending. [Source, protocol and rerun instructions](CAMELS_KR_PILOT.md)

After the bilingual workspace and public portal changes, both Python versions passed all 109 tests, including loopback HTTP. Ruff and the Chromium keyboard and layout suite passed. On the running local addresses, Chromium also checked the home queue, stage filter, data details, candidate review instructions, public questions and language switches at 320, 390, 768 and 1366 pixels. The private home showed one verified development input, zero registered projects and zero runs. The public portal listed five released questions and zero results.
