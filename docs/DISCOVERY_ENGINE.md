# Research Opportunity Discovery — design proposal

**Status:** planned, not an implemented search service. The accompanying
[`examples/opportunities.json`](../examples/opportunities.json) is a hand-curated,
illustrative research backlog checked against public references on 2026-11-28.
Its entries are candidate research questions, not certified open problems or
claims of novelty.

## Goal

Help the lab operator identify small, empirically falsifiable research questions
for which public data, an evaluation method and a plausible contribution already
exist. Prefer verifiable follow-ups to published limitations over speculative
claims that no one has solved an entire field.

Initial scope is observational astronomy, civilian hydrology, environmental
temperature research, and civilian building-energy and solar-PV measurement
research. The pilot uses curated public scholarly and dataset metadata. It is not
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

### Metadata-search proposal

Start with an offline, versioned catalog. A later literature-intake component may
offer an operator-initiated, bounded metadata lookup for reviewed query terms in
these domains. The [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)
exposes deposited scholarly metadata, including title, DOI, publication date,
and sometimes abstracts. Check its official access and rate-limit guidance before
implementing a connector. Its results may be incomplete, duplicated, or outdated;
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

The backlog demonstrates data-centered research-question design using specific
public references. It does not run literature queries, verify dataset downloads,
calculate novelty, execute experiments, discover objects, or submit manuscripts.
The next milestone is an operator-reviewed intake and record schema; a successful
pilot is a well-documented candidate whose data and validation design can be
confirmed independently, not a large count of unreviewed model suggestions.
