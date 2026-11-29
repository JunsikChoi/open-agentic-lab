# Architecture proposal

**Current implementation.** A single operator uses the CLI for writes and a loopback dashboard for reads. Both use the same journal and review services. SQLite stores small immutable records, including input and output documents, with canonical JSON payload digests. Each successful project mutation commits a snapshot, journal entries and an idempotency receipt as one transaction. See [ADR 0001](decisions/0001-local-foundation.md), the [runtime guide](LOCAL_WORKFLOW.md) and the [delivery plan](IMPLEMENTATION_PLAN.md).

The CAMELS-KR pilot keeps the source bytes in a private content-addressed file beside the journal. The G2 protocol binds the executable method and G3 binds the development observations. [Pilot contract](CAMELS_KR_PILOT.md)

The diagram and service table describe the target architecture. Remote storage, general workers, paid provider integrations, shared access and web mutations are future extensions. The optional [bibliographic lookup](decisions/0002-bounded-metadata.md) and [local inference adapter](decisions/0003-local-models.md) have separate network and data-disclosure boundaries.

## System boundaries

```mermaid
flowchart TD
    U["Lab operator"] --> W["Web dashboard"]
    W --> A["Local API"]
    A --> C["Research core"]
    A --> D["Discovery intake"]
    C --> P[("Research state")]
    C --> S[("Artifact store")]
    C --> Q["Reviewed jobs"]
    Q --> T["Isolated analysis"]
    Q -. "Opt-in suggestions" .-> M["Model adapter"]
    D -. "Approved metadata reads" .-> R["Public catalogs"]
    C --> E["Human-approved local export"]
```

The durable state is the research record, not an ongoing model conversation. Each stage is a proposed bounded action followed by a review decision. Agents write suggested artifacts; the application evaluates permissions and dependencies. Only reviewed computations and observations may establish empirical evidence. No model-generated arbitrary code or external submission runs autonomously.

| Service | Responsibility | Proposed technology |
| --- | --- | --- |
| API | Request validation, project records, workflow actions, query endpoints and local exports | FastAPI / Python |
| Core | Domain validation, revision and dependency rules, allowed transitions, approval invariants | Typed Python package |
| Persistence | Transactional research metadata, migrations, unique identities and append-only events | PostgreSQL; SQLite local prototype possible |
| Artifacts | Input/output files, content digests, manifests, retention | Local filesystem adapter; object store later |
| Discovery | Reviewed domain registry, bounded metadata lookup, deduplication, source tracking and triage | Python service, offline fixtures first |
| Worker | Explicit job types, leasing, time/resource limits, cancellation, retries | Small local queue initially |
| Providers | Optional role-specific suggestions, structured outputs, accounting, no arbitrary tool permissions | Provider-neutral adapters, mock default |
| Dashboard | Research portfolio, discovery, evidence, metrics, budgets, review, audit | React/TypeScript |

## Research data model

| Entity | Identity and core relationships |
| --- | --- |
| Lab | Local configuration, approved domain registry and budgets; owns projects |
| Opportunity | Source-backed candidate with score rationale and triage decision |
| Project | Approved question, domain, active stage, revision, status and evidence level |
| Hypothesis / protocol | Falsifiable question revision, baseline, metrics, exclusions and predeclared evaluation |
| Dataset / source | Citation, version, license, origin, units, checksum, partition and quality details |
| Artifact | Immutable content reference, producer, class, digest, dependencies and review state |
| Run | Project revision, explicit job type, input IDs, tool versions, outputs, status, model/usage, cost and retry links |
| Claim | Statement, evidence and counter-evidence IDs, qualification and review decision |
| Decision | Reviewer, gate, expected revision, decision, rationale and timestamp |
| Local release | Approved revision, manifest, checked claims, limitations and output digest |
| Event | Append-only activity, actor, project, action, reason and related artifact |

`schemas/research-project.schema.json` is a proposed envelope, not a database migration. Implement normalized storage and enforce cross-record invariants on the server. Project revision and idempotency guards prevent lost updates and duplicate execution. Every job references exact immutable input versions. Do not overwrite old experimental results, including failures. Stale downstream artifacts are visible after upstream changes.

## Lifecycle and review

See [research protocol](RESEARCH_PROTOCOL.md) for G1–G7 and evidence levels. A failed result can still be scientifically valuable; a passed stage means its evidence and limitations were recorded correctly, not that a favored hypothesis was confirmed. Users must be able to pause, reject, return for revision and complete a negative-result study.

## Separation of data and code

The public repo holds only reusable framework source, documentation and redistributable fixtures. The operator selects a private local data directory, model credentials and budget. Artifacts and databases are ignored by Git by default but ignore rules are not a security boundary. Separate lab configuration from process configuration, support backups and explicit migration, and never pack unapproved private data into the public source tree.

Use loopback-only local development initially. Shared hosting or multi-tenant access requires a separate design for authentication, authorization, network isolation, encryption and auditing before use.

## Trust and operational boundaries

- All source text and model output are untrusted, never tool instructions.
- Domain registry and reviewed research scope are human-controlled. Add only safe, lawful, non-sensitive empirical domain packs; out-of-scope or hazardous topics are unsupported.
- Dataset rights, file sizes, hashes, units and access method are checked before analysis. Remote data retrieval is restricted to approved sources and operator-reviewed tasks.
- Run only reviewed, resource-bounded analysis methods in isolation; no credential or network inheritance. Provider adapters have no automatic code execution, broad tool access or external-write capability.
- Record failed and cancelled tasks without corrupting prior evidence. Do not retry a paid or side-effecting operation without a defined idempotency and authorization model.
- No automatic publishing. Approved local packages can be shared manually after human verification and appropriate rights checks.

For planned HTTP contracts and interaction details, see [dashboard](DASHBOARD.md); for proposed jobs and role definitions, see [agent roles](AGENT_ROLES.md); for implementation order, see [handoff](ASTRA_HANDOFF.md).

