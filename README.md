# Open Agentic Lab

**An open-source, evidence-first research framework for independent empirical science.**

Imagine a research lab you can run on your own computer: a persistent workspace where AI-assisted roles help discover promising questions, inspect evidence, propose hypotheses, plan experiments, challenge findings and prepare reproducible research reports. Open Agentic Lab (OAL) is the reusable infrastructure for that vision.

> **Pre-alpha · single-investigator local workflow.** A private SQLite lab can record questions, frozen protocols, dataset manifests, review decisions and revisions. A bundled synthetic comparison and a human-gated Korean streamflow development method run in restricted Linux processes. The CLI, read-only dashboard, candidate catalogue and four assistance roles work offline with a mock provider. An explicit call can use an operator-run local llama.cpp model. The next scientific milestone is a real observational study with an independent reproduction.

## Why Open Agentic Lab?

Frontier models can make research more accessible, but compelling text is not new scientific knowledge. The lab should make **testable hypotheses, traceable observations, reproducible analyses, negative results, and independent verification** first-class objects. The person running the lab retains authority over its research scope, methods, expenditure and dissemination.

## Research workflow

```mermaid
flowchart TD
    A["Research opportunities"] --> B["Human triage"]
    B --> C["Literature and hypotheses"]
    C --> D["Reviewed data and analysis"]
    D --> E["Validation and critique"]
    E -->|"Revise"| C
    E --> F["Manuscript and review"]
    F --> G["Approved local export"]
    H["Lab dashboard"] -. "Monitor and decide" .-> D
    H -. "Inspect evidence" .-> E
```

| Component | Product responsibility |
| --- | --- |
| Research core | Persistent projects, hypothesis revisions, artifacts, evidence, review gates and audit history |
| Open Problem Discovery Engine | Source-backed candidate questions, novelty and data-access checks, feasibility ranking and operator triage |
| Agent role layer | Bounded literature, methodology, analysis, critique, reproducibility and drafting assistance |
| Scientific execution | Reviewed isolated deterministic analyses, provenance, metrics, independent evaluation and failure records |
| Web dashboard | Portfolio, research timelines, discovery, evidence lineage, jobs, model costs and approval queue |
| Dissemination | Traceable local manuscript and reproducibility package for a human to review and publish manually |
| Public community portal | Curated open problem catalogue, opt-in research attempts, reviewed results, replication links and external publication index |

Initial research areas include observational astronomy, hydrology, climate and environmental observation, and ordinary energy/building measurements. Domain packs must be reviewed for scientific validity, data permissions and responsible scope; this is not an unrestricted autonomous research or tool-execution system.

## Explore the design

| Document | Contents |
| --- | --- |
| [Implementation handoff](docs/ASTRA_HANDOFF.md) | Original sprint brief and acceptance targets |
| [Architecture](docs/ARCHITECTURE.md) | Component boundaries, data storage, contracts and portability |
| [Research protocol](docs/RESEARCH_PROTOCOL.md) | Lifecycle, evidence levels, reproducibility and validation gates |
| [Discovery engine](docs/DISCOVERY_ENGINE.md) | How to find and assess new research problems |
| [Agent roles](docs/AGENT_ROLES.md) | Role boundaries, model routing, budgets and evaluation |
| [Dashboard specification](docs/DASHBOARD.md) | Screens, layouts, observability and proposed API |
| [Publication](docs/PUBLICATION.md) | Manuscript, reproducibility bundle and manual release decisions |
| [Community portal](docs/COMMUNITY_PORTAL.md) | Public research opportunities, participant journeys, result index, moderation and local-lab integration |
| [Roadmap](docs/ROADMAP.md) | Milestones and definition of done |
| [Project JSON Schema](schemas/research-project.schema.json) | Proposed versioned interchange contract |
| [Example research opportunities](examples/opportunities.json) | Five source-backed candidate questions; not certified novel findings |
| [Coding-agent guide](AGENTS.md) | Engineering constraints and implementation entry point |

## Run a local lab

Use Python 3.11+ on Linux. The fixed analysis also requires CPython and the system library `libseccomp.so.2`. The commands below run directly from a clone with no Python or Node packages to install. The default lab lives at `~/.local/share/open-agentic-lab`. Set `OAL_DATA_DIR` to use a different private directory outside the checkout. Commands create it with mode 0700 if needed.

```bash
git clone https://github.com/JunsikChoi/open-agentic-lab.git
cd open-agentic-lab
python3 -m apps.cli init
python3 -m apps.cli candidates --domain hydrology
python3 -m apps.cli create --domain energy_data --title "Synthetic baseline check" \
  --question "Can I reproduce the two errors in the bundled fixture?" \
  --actor operator --request-id create-fixture-1
python3 -m apps.api
```

Visit [the local dashboard](http://127.0.0.1:8766/). It opens a bilingual (Korean/English), light/dark-themed React research control room where you can explore candidate briefs, create projects, submit G1–G7 stage artifacts, record human gate approvals, run isolated analyses with metric charts, inspect the SVG provenance graph, invoke bounded role suggestions and export approved local bundles. The CLI remains available for all operations (`python3 -m apps.cli --help`). See [ADR 0004](docs/decisions/0004-interactive-dashboard.md) and the [walkthrough](docs/LOCAL_WORKFLOW.md).

| Available locally | Current scope |
| --- | --- |
| Project and evidence journal | Immutable versions, hashed records, scoped decisions, exact-retry replay, optimistic concurrency and revision history |
| Study protocol | Literature, hypothesis, data, analysis, validation, manuscript and review. A separate operator decision authorizes a local draft |
| Computation | A 10-row synthetic check and a [CAMELS-KR observational pilot](docs/CAMELS_KR_PILOT.md) with a pinned development gauge, source coverage check and gated baseline comparison |
| Assistance | Four operator-invoked roles, deterministic mock or opt-in local llama.cpp inference, bounded public context, recorded usage and request limits |
| Discovery | Five versioned candidate briefs, operator triage and optional bounded Crossref metadata lookup. Cached reads work offline |
| Dashboard | Local read-only portfolio, project history, runs, evidence references, decisions and discovery |
| Public catalogue | Build a separate static site with `python3 -m apps.portal /tmp/oal-public-site` (choose a new directory). Read the project introduction in Korean or English, browse candidates and download versioned briefs. Public results await reviewed contributions |

Run `make check` for the offline test suite and compilation checks. The [implementation plan](docs/IMPLEMENTATION_PLAN.md) lists delivery dependencies and acceptance criteria. [ADR 0001](docs/decisions/0001-local-foundation.md) records the stack choice, schema conflicts and release boundaries.

## Repository layout

| Location | Responsibility |
| --- | --- |
| `packages/research_core` | Local store and review workflow |
| `workers` | Fixed numerical comparison and process isolation |
| `packages/providers`, `packages/discovery` | Bounded role adapters and opportunity intake |
| `apps/cli`, `apps/api`, `apps/dashboard` | Operator commands and local observability |
| `apps/portal`, `catalog`, `examples` | Independent static catalogue, public metadata policy and redistributable fixtures |
| `schemas`, `docs`, `tests` | Proposed interchange schema, design decisions and executable acceptance tests |

The public repository supplies the software. Credentials, research, approvals, lab databases and exports belong in the operator's private directory. A fork of this repository on GitHub is public. Building the public catalogue reads the distributed public seeds. A release, deposit, registration or publication requires its own human process.

## Contributing and license

Contributions are welcome, especially research methodology, data provenance, verified dataset references, accessibility, reproducibility and empirical validation. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

The framework is licensed under [MIT](LICENSE). Third-party datasets, articles and model services retain their own terms. Results generated by the framework must not be represented as confirmed discoveries or peer-reviewed publications without appropriate independent evidence and verification.

