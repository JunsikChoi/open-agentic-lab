# Roadmap

The table below describes release targets. The [delivery plan](IMPLEMENTATION_PLAN.md) tracks what has shipped in the working tree and what remains before each milestone can graduate. The local workflow is currently pre-alpha.

| Milestone | Deliverables | Acceptance |
| --- | --- | --- |
| v0.0 — Design | Public repo, license, architecture, protocol, dashboard, discovery, schema, samples | Reviewed coherent design and documented scope |
| v0.1 — Local foundation | Local API and UI shell, migrations, persistent records and test fixture | Clean clone boots offline; records persist; unit/integration tests pass |
| v0.2 — Evidence workflow | Stage gates, datasets, versioned artifacts, reviewed deterministic analysis and local export | Independent rerun matches fixture; invalid transitions and synthetic-evidence promotion are blocked |
| v0.3 — Observatory | Interactive dashboard, evidence lineage, reviews, run telemetry and cost limits | User can inspect every decision and result without fabricated metrics |
| v0.4 — Discovery | Bounded source metadata search and candidate triage | Deduplication, missing-data and novelty uncertainty handled; no auto-start |
| v0.5 — Model assistance | Mock and selected live provider adapters, structured role suggestions, usage logging | Explicit opt-in, offline tests, limited context and human approval gates |
| v0.6 — Empirical pilots | Two real, rights-cleared studies and reproducible study packages | Independent validation attempts and accurate limitations, including null results |
| Independent portal track P0–P2 | Static domain-organized problem explorer, reviewed contributions and results archive | Versioned briefs, honest empty/results states, human-reviewed result metadata; no public lab data or agent execution |
| Later | Reviewed domain packs, community contributions, release packaging and safe self-hosting | Each pack specifies data rights, testable metrics, verified methods and controls |

## Research pilots

1. Variable-star catalog or photometry confirmation using separate observations. Compare existing published work and avoid claiming a discovery simply from a classifier output.
2. CAMELS-KR out-of-basin hydrology evaluation using actual observed flow and block holdouts rather than reconstruction targets.

Additional candidates are in `examples/opportunities.json`. Start small. The software is useful even if a study yields no new finding.

The public research portal can be launched independently of provider integrations and later grow with actual research outcomes. Start with static hosting and human-reviewed catalogue files; defer accounts, hosted research, and more complex infrastructure until there is demonstrated demand. See [the community portal design](COMMUNITY_PORTAL.md).

## Non-goals

Unattended external publication, arbitrary tool execution, high-risk research automation, mass outreach, fabricated science, unreviewed experiments, or operational decisions in safety-critical systems. Multi-tenant hosting is a separate future design, not a prerequisite for a personal lab.

