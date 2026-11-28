# Open Agentic Lab

**An open-source, evidence-first research framework for independent empirical science.**

Imagine a research lab you can run on your own computer: a persistent workspace where AI-assisted roles help discover promising questions, inspect evidence, propose hypotheses, plan experiments, challenge findings and prepare reproducible research reports. Open Agentic Lab (OAL) is the reusable infrastructure for that vision.

> **Project status: design scaffold (pre-alpha).** This repository contains the product plan, architecture, research protocol, dashboard specification, proposed schema and curated research-question examples. The API, dashboard, agent providers, data integrations, experiments and publication workflow are not implemented yet. See the implementation handoff and roadmap to begin development.

## Why Open Agentic Lab?

Frontier models can make research more accessible, but compelling text is not new scientific knowledge. The lab should make **testable hypotheses, traceable observations, reproducible analyses, negative results, and independent verification** first-class objects. The person running the lab retains authority over its research scope, methods, expenditure and dissemination.

## Product design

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

| Component | Planned responsibility |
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
| [Implementation handoff](docs/ASTRA_HANDOFF.md) | Ordered development sprints, deliverables and acceptance tests |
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

## Repository layout

```text
open-agentic-lab/
├── apps/
│   ├── api/             API boundary (planned)
│   ├── dashboard/       Private web control room (planned)
│   └── portal/          Public research catalogue (planned)
├── catalog/             Reviewed public-only problem and result index (planned)
├── packages/
│   ├── research_core/   Research state and evidence (planned)
│   ├── discovery/       Opportunity intake (planned)
│   └── providers/       Model adapters (planned)
├── workers/            Bounded research jobs (planned)
├── schemas/            Proposed interchange contracts
├── examples/           Candidate studies and labeled fixtures
├── docs/               Architecture, protocol and product design
└── AGENTS.md           Coding-agent and contributor guide
```

The proposed stack is Python/FastAPI, PostgreSQL (SQLite for a limited prototype), a local or S3-compatible artifact store, reviewed background tasks, React/TypeScript and vendor-neutral model adapters. Choices are deliberately not finalized; implementers should use architecture decision records.

## Build your own lab

Clone the public source or fork it if you want to modify the framework:

```bash
git clone https://github.com/JunsikChoi/open-agentic-lab.git
cd open-agentic-lab
```

Start with [the implementation handoff](docs/ASTRA_HANDOFF.md). There is no runtime command yet. `.env.example` documents proposed configuration keys, not a working configuration loader.

The **public framework** and a **personal lab instance** are separate. Your model configuration, data, unpublished research, private notes and results belong in private local storage or an independent private repository. A GitHub fork of a public repository is public. Ordinary lab users should be able to follow upstream releases without publishing their research or maintaining their own fork.

The planned public portal adds an optional third layer: anyone can browse curated research questions by domain, download a versioned brief, work on it privately, or propose a new question. Contributors may manually share reviewed positive, negative or inconclusive results, reproducibility materials and verified publication links. The portal is an index and collaboration surface, not a hosted lab or scientific peer-review authority. See [the portal design](docs/COMMUNITY_PORTAL.md).

## Contributing and license

Contributions are welcome, especially research methodology, data provenance, verified dataset references, accessibility, reproducibility and empirical validation. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

The framework is licensed under [MIT](LICENSE). Third-party datasets, articles and model services retain their own terms. Results generated by the framework must not be represented as confirmed discoveries or peer-reviewed publications without appropriate independent evidence and verification.

