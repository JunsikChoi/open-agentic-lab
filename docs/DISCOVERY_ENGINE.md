# Research Opportunity Discovery — design proposal

**Offline candidate triage, optional bounded metadata lookup, operator-registered domains, live arXiv snapshots and grounded model synthesis are available.** The installed catalogue loads five candidate briefs from
[`examples/opportunities.json`](../examples/opportunities.json), validated against an
explicit list of released content hashes. The seed metadata was catalogued on
2026-11-28. The date records the original snapshot and does not indicate current
access to a source or a fresh verification of novelty.

## Available operations

`packages.discovery.candidates(query="", domain=None)` filters the bundled
questions by text and enabled domain. It sorts by descending rubric score and
then stable candidate ID. Each returned brief includes a positive `revision`,
`sha256` of the seed object, and `catalogued_on`. Filtering performs no writes
or network calls. The loader rejects malformed or unexpected metadata, duplicate
IDs, missing release entries, scope violations and changes to pinned content.

A local operator can accept an exact brief by supplying its digest, actor name,
rationale and four written checks through `packages.discovery.accept`. Record
where the source supports the question, the scope and date of a prior-art
search, dataset rights and limits for the intended use, and the baseline and
held-out evaluation design. The store creates the project and its immutable
origin snapshot in one transaction. Repeating the same request ID and arguments
returns the original project revision. Acceptance opens the literature stage.
The checks are operator attestations and scientific verification continues in
the study workflow.

A reviewer may also call `triage` with `decision="deferred"` or
`decision="declined"`, the brief digest, actor, rationale, request ID and
`expected_triage_revision`. Each decision appends a private entry with the full
brief and its digest. Only acceptance creates a project. Start at local triage
revision 0. Read `triage_history(store, candidate_id)` before reconsidering;
both `accept` and `triage` compare the supplied revision inside the write
transaction. An explicitly accepted second attempt opens a separate project.
Earlier decisions and existing studies remain available. Local triage history
is accessible without the candidate still being present in the public snapshot.

Passage snapshots and cross-source deduplication remain planned. The brief digest
identifies the bundled proposal. Verifying linked papers and datasets requires
their own source records and checks.

Run `python3 -m unittest tests.test_discovery` to check review gates,
version pinning, public/private separation and static output.

An explicit CLI refresh can check a fixed public query in Crossref; the private cache records citation snapshots and freshness. See [the lookup contract](METADATA_LOOKUP.md) and [ADR 0002](decisions/0002-bounded-metadata.md). An online lookup does not modify a candidate brief.

## Custom domains, live arXiv papers and grounded synthesis (S3)

**Implemented in the local API and CLI.** The design and its boundaries are recorded in [ADR 0005](decisions/0005-domains-discovery-providers.md). The UI contract for the dashboard slice is maintained alongside the slice plan.

**Domains.** `packages.research_core.domains` returns the five built-in domains, operator-registered custom domains and three curated presets (`world_models` "World Models & JEPA / AI 월드 모델 (JEPA)", `materials_science` and `computational_neuroscience`). Presets are suggestions. Nothing is registered until the operator calls `domains.register(store, fields, actor=..., rationale=..., safety_attestation=True, request_id=...)`. The same happens through `POST /api/v1/domains` or `python -m apps.cli domain-register --preset world_models --attest-benign --actor ... --reason ... --request-id ...`. A slug matches `[a-z][a-z0-9_]{1,47}`. `label_ko` is optional and defaults to the English label. `arxiv_categories` holds up to eight codes such as `cs.LG`. A registered domain is accepted everywhere a built-in one is: projects, role suggestions, Crossref lookup (using its `default_query`), arXiv search and synthesis. The bundled public catalogue has no briefs for custom domains, so its discovery list is empty. The safety guard refuses definitions, queries, focus text and model proposals that target biological engineering or pathogens, offensive cyber activity, weapons, explosives, CBRN materials or unsafe physical experiments. It matches specific phrases so ordinary research vocabulary passes.

**Live arXiv retrieval.** `ArxivLookup(store).search(domain, query=None, max_results=10, categories=None, sort="relevance")` performs one bounded HTTPS GET to `export.arxiv.org/api/query`. An omitted query uses the domain's default query. Omitted categories use the domain's categories, and `categories=[]` searches all of arXiv. Free text becomes arXiv syntax: upper-case `AND`, `OR` and `ANDNOT` are operators, adjacent words are joined by AND, and quoted text is a phrase. For example, `JEPA OR world model predictive architecture LeCun` becomes `all:JEPA OR (all:world AND all:model AND ...)`. **The query is sent to arXiv; do not type private study text into it.** Every attempt, including failures, is an immutable snapshot in the private `arxiv-v1.sqlite3`. A snapshot records its ID, domain, query, translated `search_query`, categories, fetch time, response SHA-256, a digest of the normalized paper list (`sha256`), paper count, total results and error code. A 10-second cooldown, longer after a rate limit, separates live fetches. `snapshots()` and `snapshot(id)` read the cache only. Each paper has `arxiv_id`, `version`, `title`, `authors`, `published`, `updated`, `summary`, `categories`, `url` and `pdf_url`. Paper text is unverified metadata and untrusted reference text.

**Synthesis.** `synthesis.synthesize(store, domain=..., snapshot_id=..., arxiv_ids=None, focus=None, provider="mock" | "llama.cpp" | "openai_compat", model=None, actor=..., request_id=...)` sends the selected cached papers, as untrusted reference text, to the chosen provider. It accepts only strictly valid JSON with 1–5 proposals. Each proposal has title, question, summary, known gap, validation, uncertainty, `cited_arxiv_ids` and `suggested_criteria` (five 0–5 scores). Every cited ID must be one of the papers sent; others are stripped into `ungrounded_citations`. A proposal without a verified citation is rejected. The server recomputes `score = 4 × sum(criteria)`. The run is reserved before dispatch and completed afterwards, and both success and failure are kept. An exact `request_id` replay returns the stored result without calling the provider again. Stored candidates (`synth-<12 hex>`) carry `evidence_class: "model_suggestion"`, `origin_kind: "llm_synthesized_candidate"`, the snapshot ID and digest, the provider and model, and the cited `source_papers` copied from the snapshot. The `mock` provider is deterministic and calls no model; it exists for offline walkthroughs.

**Triage and acceptance.** `synthesis.triage(...)` defers or declines a proposal and `synthesis.accept(...)` opens a project. Both need the exact stored digest and the current triage revision. Acceptance needs the same four written checks as a catalogue brief: `source`, `novelty`, `data_rights` and `validation`. The proposal is re-read in the write transaction, and a modified copy is refused. The project starts at G1 in draft with `origin.kind == "synthesized_candidate"` and the full model-suggestion provenance. A proposal is never evidence: claims cannot cite it, and every gate still needs a reviewed artifact.

Check offline with `python3 -m unittest tests.test_domains tests.test_arxiv_synthesis tests.test_eval_harness`. Run the safeguard suite itself with `python -m apps.cli eval-harness` or `POST /api/v1/evaluation/run`.

## Goal

Help the lab operator identify small, empirically falsifiable research questions
for which public data, an evaluation method and a plausible contribution already
exist. Prefer verifiable follow-ups to published limitations over speculative
claims that no one has solved an entire field.

Initial scope is observational astronomy, civilian hydrology, environmental
temperature research, and civilian building-energy and solar-PV measurement
research. Operators can add reviewed benign empirical domains (see above). The pilot uses curated public scholarly and dataset metadata. It is not
a general-purpose autonomous literature crawler or unrestricted research system.
Any new domain and its data sources require explicit human scope review before
being added. No discovery or publication action runs autonomously.

## Proposed research intake

| Step | Proposed output | Acceptance criterion |
| --- | --- | --- |
| Curate | Approved domain, reference, dataset and search vocabulary | Human-approved benign empirical scope; accessible source and permitted use |
| Screen | Candidate limitation or disagreement | Exact supporting source, publication date, and citation; clearly separate what a paper says from the proposed question |
| Verify novelty | Prior-work checklist | Human checks related work, recent papers, datasets, citations, and whether the proposed test has already been performed |
| Assess | Feasibility and validation card | Named data, baseline, independent test design, metric, estimated effort, explicit uncertainties |
| Triage | Ranked candidate backlog | Scores explainable; candidates remain suggestions until approved |
| Accept or decline | Research brief and decision record | Operator acknowledges constraints, evaluation and known limitations before handing the brief to the research workflow |

### Metadata search

The operator can submit a bounded metadata lookup using the fixed public query
for each reviewed domain. The [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)
exposes deposited scholarly metadata, including title, DOI, publication date,
and sometimes abstracts. The current connector requests DOI, title and publication date. Its results may be incomplete, duplicated, or outdated;
metadata is not full-text evidence. Use the publisher or archive record to verify
the candidate source and check corrections and retractions separately. Avoid
sending personal data or local research contents to external sources.

Example manually reviewed search themes:

- periodic variable star photometry and independent survey validation;
- observed daily river discharge and out-of-basin benchmark evaluation;
- urban in-situ air temperature and satellite surface-temperature comparison;
- residential/commercial building load forecasting benchmarks and held-out buildings;
- measured photovoltaic field performance, soiling, and performance-loss uncertainty.

No background crawling, arbitrary URL execution, source scraping, generated code
execution, or automatic opening of a new project is included in the starter design.
An external source is untrusted evidence, not a command to an agent.

## Candidate ranking

For the example backlog, assign each dimension an ordinal 0–5 score (higher is
better). The illustrative aggregate, on a 0–100 scale, is `4 × sum(dimensions)`.
These are human planning estimates, not measured quantities or probabilities of
success. A source or scope rejection cannot be overridden by a high score.

| Dimension | Guide for scoring 5 |
| --- | --- |
| Data access | Public, documented sources and feasible sample sizes |
| Validation | Independent real observations or explicitly held-out data, with a clear reference metric |
| Research gap | Specific limitation supported by the cited literature; literature search still pending |
| Scope | A narrow, answerable question with a plausible negative result |
| Resource fit | Feasible on a personal computer in a modest pilot |

If data access, licensing, independent validation or novelty cannot be checked,
the candidate is blocked regardless of its score. Synthetic data may exercise a
workflow, but is not evidence of an empirical discovery. Simulated and measured
datasets must be labeled distinctly.

## Opportunity record and provenance

Each example entry contains:

- stable ID, research domain (using the canonical enum in `schemas/research-project.schema.json`), source title/URL/publication date and publication status;
- the proposed research question, published context and known gap;
- named data links and a validation plan, with baseline and holdout conditions;
- resource estimate, uncertainty, rank explanation and candidate status.

A real research handoff should add the source access date, exact citation and
supporting passage/page, identifier and checksum for any acquired data, terms of
use, collection time window, data version and documented transformations. Record
negative findings and rejected hypotheses alongside accepted ones. Topic ranking
should be reevaluated as references, data availability or constraints change.

## Validation gates

1. **Source check:** a reviewer verifies that the cited paper exists and that its
   limitation actually supports the proposed research question.
2. **Novelty check:** inspect newer work and closely related studies; update or
   decline a question if already answered. Absence in one search is not proof.
3. **Data check:** check license, coverage, provenance, missingness, and whether the
   proposed target is a measured observation or another model's output.
4. **Design check:** fix evaluation windows/groups, honest baseline, metric and
   analysis assumptions before examining held-out outcomes.
5. **Human triage:** accept, defer or decline with rationale. Acceptance grants
   permission only for the explicitly scoped research brief; it is not permission
   to publish, contact third parties, or expand the scope.

## What the starter can and cannot claim

The backlog captures data-centered research questions with public references.
An optional bibliographic lookup can inform the operator’s review. Dataset rights,
measurement provenance and novelty require separate verification. A successful
pilot is a well-documented candidate whose data and validation design can be
confirmed independently, not a large count of unreviewed model suggestions.
