# Agent roles and execution model (proposal)

An agent is a bounded research-assistance role, not an independent scientist. Its permissions are determined by the application and operator, never by its prompt or its own output. Begin with mock agents and manually initiated tasks; add a model provider only after the evidence system is tested.

## Role catalog

| Role | Reviewed input | Output | Boundary / acceptance |
|---|---|---|---|
| Research coordinator | Approved brief, current stage, budget | Proposed next task and rationale | Human controls scope and progression |
| Literature assistant | Reviewed citations and allowed source excerpts | Source ledger, comparison of findings, uncertainty | Exact claims and citations checked by human; no unsupervised retrieval |
| Hypothesis assistant | Research question and verified literature | Falsifiable alternatives, initial methods and limitations | Human approves and freezes analysis plan |
| Data curator | Approved dataset record and metadata | Manifest, units, missingness/coverage checks | Deterministic checks; no arbitrary downloads or access to secrets |
| Analysis assistant | Frozen inputs, protocol and authorized method | Proposed interpretation of deterministic results | Only reviewed isolated routines produce numerical results |
| Statistician | Computed metrics, design, assumptions | Critique, uncertainty and bias checks | Human decides whether checks are adequate; no causal claims from correlation |
| Critical reviewer | Claims, evidence and known limitations | Counter-explanations, leakage concerns, missing evidence | Does not see restricted holdout during development; model disagreement is not independent evidence |
| Reproducibility assistant | Approved analysis manifest and identified inputs | Human-readable rerun steps and comparison report | Reproduction status requires independently executed, recorded checks |
| Writing assistant | Reviewed claims and reference IDs | Manuscript draft with limitations and disclosure | Unsupported claims remain flagged; no invented citations |
| Review assistant | Draft and claim-to-evidence links | Review findings and requested revisions | Human decides whether to accept or reject |

The principal investigator is the person operating the lab. Independent peer review is external to these roles.

## Planned job record

Each bounded role invocation has its own ID, project and revision, role, authorized input artifact IDs and digests, selected provider/model/version, requested output schema, timestamps, status, token usage if supplied, estimated and actual cost if available, errors, retry parent, output artifact ID and the responsible human decision. The payload stores only necessary reviewed context, not secrets or entire unrelated datasets. No role can escalate its own privileges, modify prior evidence, bypass a review, or submit to a third party.

## Routing and budgets

- Keep a provider-neutral interface. `mock` is the default; live providers are explicit opt-in.
- Allow operator-set project and task budgets, request/time limits, and cancellation. Reserve or check budget before a paid call and stop safely when a limit is reached. Unknown usage is displayed as unknown, not zero.
- Route cheap, constrained categorization tasks differently from difficult interpretation and critique only after measuring quality. Log the actual provider and model, not just a role name.
- A model failure is represented as a failed run with an error; preserve the old artifact and allow a reviewed retry. Outputs do not automatically authorize further actions.
- Treat all external content and model messages as untrusted text. Do not execute model-generated shell instructions or accept requested network, credential or tool access.

## Evaluation before enabling a role

Use a fixture of verified inputs, compare suggested claims to source passages and deterministic metrics, and score citation correctness, unsupported statements, omissions, uncertainty, and cost. Include adversarial instructions embedded in sources and missing-data examples. Require the application to reject schema violations and evidence promotion without an external or human record. Document unresolved error rates; higher model confidence is not evidence quality.

