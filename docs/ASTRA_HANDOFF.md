# Implementation handoff

This is the original product handoff. Start new implementation work from the [delivery plan](IMPLEMENTATION_PLAN.md) and [accepted local architecture](decisions/0001-local-foundation.md). Consult the [local workflow](LOCAL_WORKFLOW.md) for runnable commands. The sprint targets below include capabilities still in development.

## Product goal

Enable one individual to operate a persistent empirical research program with multiple bounded AI-assisted roles. The system helps find tractable research gaps, design and document studies, collect known public numeric data, analyze it reproducibly, check claims, and prepare manuscripts for a human's decision to disseminate them. The dashboard is the control room, not an autonomous scientist.

The software is the reusable public upstream. The lab instance is separate: its name, model routing, secrets, source snapshots, runs, approvals, and unsubmitted results must live outside the repository (or in explicitly ignored local storage). A private independent clone or separate private repo is suitable for customizations; a public GitHub fork is public too. Pull reusable improvements back upstream without transferring private research.

## Recommended initial stack (subject to recorded ADRs)

| Layer | Starting choice |
|---|---|
| API | Python 3.11+ and FastAPI, typed contracts |
| Research state | PostgreSQL; SQLite is suitable for a deliberately limited local prototype |
| Database schema | Versioned migrations, transactional state transitions |
| Dashboard | React + TypeScript, accessible responsive UI |
| Artifact store | Local filesystem adapter with checksums; S3-compatible option later |
| Worker | Bounded job queue, explicit leases, cancellation, retry policy |
| Scientific analysis | Deterministic Python scripts/notebooks reviewed by an operator; isolated execution |
| Model providers | Adapter interface, opt-in providers, task limits and cost accounting |
| Development | Local compose or equivalent, mock services, unit/integration tests |

First choose a single implementation stack and record decisions in short ADRs. Do not lock the project into any one model vendor or an external hosted database.

## Delivery plan and acceptance tests

### Sprint 0 — make the repository runnable

- Set up Python and TypeScript package manifests, formatting/linting/tests, documentation and local configuration.
- Create a read-only health endpoint and dashboard shell with honest empty states.
- Add a local development bootstrap with no external account or API key required.
- Acceptance: fresh clone boots locally from documented commands; test suites work offline; no runtime data or keys appear in `git status`.

### Sprint 1 — research state and evidence

- Implement project, question/hypothesis revision, dataset manifest, artifact, run, review, and event persistence. Enforce allowed stage transitions transactionally.
- Ingest a tiny, openly redistributable numeric fixture, conspicuously labeled synthetic. Hash the raw input and manifest the units, source and processing code.
- Analyze using a reviewed deterministic routine (e.g., comparing a prediction against an observation and simple reference baseline); store output and error metrics with run identity.
- Acceptance: a project can complete the stages with an audit trail; missing evidence prevents downstream validation; invalid transitions and duplicate/retried jobs fail safely; the demo cannot be described as novel empirical evidence.

### Sprint 2 — research control room

- Add the project list and detail lifecycle, evidence and artifact viewers, experiment comparison, run telemetry, approval queue, settings and discovery explorer described in `DASHBOARD.md`.
- Show actual stored values; clearly distinguish fixtures, suggestions, queued/running/completed/failed jobs, operator reviews, and verified observations.
- Acceptance: create a project from a reviewed seed opportunity, start a bounded task, inspect its input/output/limitations, cancel or retry safely, and export an approved local draft. No outbound publication action is present.

### Sprint 3 — open problem discovery

- Implement read-only scholarly metadata retrieval for selected benign research areas, using a reviewed registry and documented APIs, rate and size limits, and caching.
- Create manually triaged candidate records with sources, quoted-evidence location (not fabricated), uncertainty, ranking rationale, feasible data/verification path, and rejection reasons. Discovery does not launch a study automatically.
- Acceptance: deterministic fixture-based tests cover deduplication, missing metadata, stale sources, ambiguous novelty and error recovery; external results remain unverified until a researcher approves them.

### Sprint 4 — reviewed agent assistance

- Add provider adapters only after the scientific and human gates work. Model roles may suggest methods, summarize a bounded verified source or critique a result; keep the model output visibly labeled and never let it grant itself more access.
- Track per-run model/version, input artifact references, output, latency, token usage (when supplied) and estimated/actual budget. Fail closed on quota or provider errors.
- Acceptance: offline mock provider is the default; prompts and artifacts have provenance; live calls are explicit opt-in; unsupported topics and unreviewed tool requests are blocked; model agreement is not elevated to independent evidence.

### Sprint 5 — first real studies and dissemination package

- Pick two independent benign research areas from the reviewed starter examples. Begin with public observations and metrics that can be checked locally. Confirm licensing and complete a prior-art search before claiming novelty.
- Develop a reviewable research package: versioned methods, data manifest and license notes, results, reproducibility instructions, limitations, disclosure of AI assistance, claim-to-evidence references and local manuscript.
- Acceptance: an independent reproducer can inspect the package and re-run the declared method. External specialist review and publisher acceptance are separately recorded by humans, never inferred.

### Parallel portal track — public problem and research result catalogue

- See [COMMUNITY_PORTAL.md](COMMUNITY_PORTAL.md). Start with a static public site in `apps/portal/`, seeded with reviewed, clearly labeled candidates and an honest empty results view. Include field filters, problem detail pages, versioned downloadable briefs, and contribution guidance.
- Keep the public `catalog/` separate from every private lab. No backend or hosted agent execution is required for the initial public site. Public contributions are manually reviewed in pull requests; no automatic uploads or claims of peer review.
- Once the local evidence workflow is ready, define versioned, data-only problem-brief and sanitized result-manifest interchange. Support explicit human import/export; allow independent attempts and replications of the same question, including negative or inconclusive results. Do not sync lab databases or credentials.
- Acceptance: public users can understand the research gap, data sources and verification criteria, retrieve a brief, view actual result metadata and external publication status, and propose a new question or rights-cleared result without exposing private research. Only reviewed records appear publicly. Keep public inclusion, scientific validation and publication distinct. The private lab remains usable without the portal.

## Explicit non-goals for v0.1

- A universally capable autonomous agent that discovers a question, uses arbitrary tools, runs unreviewed experiments, and publishes without human approval.
- Clinical or high-risk biological, offensive-security, military, or other unsafe research automation.
- Claims of general scientific discovery solely from a language model, proxy benchmark or synthetic dataset.
- A hosted multi-tenant SaaS, automatic lab creation on a third party, credential brokerage, or automatic journal submissions.

## First two pilot programs

Use the seeds in `examples/opportunities.json` as *candidate questions*, not established gaps. Prefer (1) catalog/observation cross-checking of variable stars with verified astronomical data and (2) a cross-basin held-out evaluation in CAMELS-KR. A real scientific result is not an acceptance criterion for the software itself. The criterion is that the lab can preserve, challenge, and reproduce the analysis even when the hypothesis fails.

## Completion reporting

For each sprint report the final source commit, changed contracts, tested commands, pass/fail results, data provenance, outstanding risks, and next action. Keep planned capabilities separate from working ones. Use the project license for code; record separate licensing for each external dataset and research result.

