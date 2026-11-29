# Open Agentic Lab — public research portal (proposal)

**Implemented P0 static catalogue, available locally.** Build with
`python3 -m apps.portal /path/to/new-catalogue` and open the generated
`index.html`. The destination must be new and its parent must exist. The build
requires neither network access nor a local lab database. Every page works
from disk and under a static hosting subdirectory. No site is deployed by this command.

The Korean homepage introduces the lab before the candidate list. Its English
counterpart is `index.en.html`. Every field, question, results page and contribution
guide has both a Korean and an English edition. The language links switch to the
corresponding page, including the current field filter, and subsequent navigation
uses the chosen language. Both editions download the same original, English
release-pinned JSON bytes. The public builder takes no private lab input.

The release contains the five public candidate briefs, field filters, per-brief
source and evaluation details, versioned JSON downloads, contribution guidance,
and an empty reviewed-results view. Each field, including a field with zero
briefs, has a shareable page. The source allowlist and review procedure are
described in [the public catalogue](../catalog/README.md). The current briefs
are proposed studies with unresolved novelty and data rights questions.
Real result submissions, public attempt records, importer and moderation contracts
belong to P1/P2. Run `python3 -m unittest tests.test_discovery.PortalTests tests.test_portal_languages`
to check reproducibility, link integrity, output isolation and existing-file preservation.

## Vision

Create a public, domain-organized catalogue of tractable empirical research questions and an index of the evidence-bearing work people choose to share. A researcher can select a curated problem, import its versioned brief into their local lab, or develop their own question. Different people may investigate the same question independently. Results should accumulate even when they contradict a hypothesis or are inconclusive.

The portal has three equally important functions: discover an appropriate question, find prior research attempts so that effort is not lost, and communicate verifiable outcomes. It should be useful with one contributor and five well-curated problems, without assuming that a large community will emerge.

## Public portal vs. private research lab

```mermaid
flowchart TD
    P["Public problem catalogue"] --> B["Versioned research brief"]
    B --> L["Private local lab"]
    N["Researcher's own question"] --> L
    L --> E["Reviewed local evidence package"]
    E --> M["Human chooses what to share"]
    M --> R["Manual community review"]
    R --> G["Public results index"]
    G --> P
```

The public site reads only reviewed public catalogue records. A local lab may download a data-only brief and explicitly import it, but the brief must never carry executable instructions or silently grant credentials, tools, connectivity, or new domain permissions. The operator reviews scope, sources, methods, rights, and budgets locally. Private research remains private unless the operator deliberately prepares and submits a rights-cleared, redacted result. There is no automatic synchronization of lab databases, no public access to running agents, no collection of local credentials or private run traces, and no automatic external publication.

## Public information architecture

| Page | Contents and primary action |
| --- | --- |
| Home | Mission, selected problems, recent reviewed work, how to run your own lab, contribution guide |
| `/problems` | Browse by curated domain, observational data availability, verification method, difficulty, and triage state; filter and sort |
| `/problems/:id` | Research question, documented gap, important prior work, data references and limitations, acceptance criteria, version history, independent attempts, downloadable brief |
| `/results` | Search completed and ongoing evidence-bearing public contributions; distinguish positive, null, contradictory and inconclusive findings |
| `/results/:id` | Claim, methods, datasets, code/artifact references and licenses, limitations, review status, replication links, author-approved attribution, corrections and external publication identifiers |
| `/contribute` | How to propose a question, start from a brief, voluntarily register an attempt, submit a result or independent replication, and report a concern |
| `/about` | Framework release and installation links, catalogue methodology, governance, AI assistance disclosures, scientific and safety boundaries |

The private dashboard remains the lab's operational control room. The public portal must not display estimated costs or activity from a private lab, unless a contributor explicitly chooses to disclose a sanitized summary.

## Participant journeys

1. **Pick an existing problem:** browse a field, inspect prior work and independent validation design, download a versioned brief, then review and create a project inside the local lab. A public opt-in attempt link is optional, and does not reserve the problem or exclude other researchers.
2. **Bring a new question:** work privately first if desired. To propose it publicly, submit a narrow candidate question with supporting literature, documented limitation, data source, proposed test, feasible scope, and uncertainties. Maintainers review relevance, duplicates, rights and responsible scope before listing. A newly discovered question is not automatically a verified open problem.
3. **Share a result:** complete the local evidence and review gates, prepare a local reproducibility package and manually choose which public metadata, artifacts and links to share. For example, submit a reviewed structured result entry via a GitHub pull request. The portal never accepts a claim that a model run alone established a finding.
4. **Replicate or challenge:** use the referenced protocol and datasets, submit an independent replication or a carefully documented contradictory result linked to the exact earlier version. Preserve both attempts and revise the displayed problem summary if warranted.
5. **Link a publication:** a contributor can submit a preprint, data deposit or published paper link. Maintainers verify the identifier and record its actual status; no automated journal submission, mass outreach or claims of peer review from an index entry.

## Catalogue model

### Problem record (proposed)

Every entry has a stable public ID and explicit revision, title, domain, question, context, supporting source references and dates, known limitations, data links and access/licensing checks, suggested validation design and metrics, reference baselines, rough resource/difficulty estimate, novelty caveat, maintainer triage decision and associated attempt/result IDs. Version history records corrections, scope changes, duplicates and superseded questions. Feasibility scores are planning estimates, not probabilities of discovery.

### Attempt record (optional, opt-in)

A public attempt may identify an author-approved display name or organization, selected problem and exact revision, proposed public scope, optional public repository link and a status. A registration is a collaboration signal, never exclusive ownership, a claim priority guarantee, or evidence of progress. Allow multiple independent attempts on one problem. Do not require participants to publish their work in progress.

### Result record (proposed)

| Field group | Minimum public content |
| --- | --- |
| Identity | Result ID, version, relevant problem revision or new question, contributor-approved attribution |
| Claim | Concise falsifiable statement; outcome and evidence level; limitations and competing explanations |
| Provenance | Verified citations, versioned dataset identifiers and terms, permitted retrieval instructions, methods, published artifact/code links and content hashes where available |
| Validation | Baseline and holdout design, measured metrics, uncertainty, data/analysis limitations, model assistance disclosure, relevant independent attempts |
| Dissemination | Versioned repository/deposit/preprint/venue link, publication status, checked date, correction or retraction references |
| Review | Manual catalogue inclusion decision and why; independent expert or replication evidence separately recorded only if actually supplied |

Strong claims must be tied to reviewed evidence. A public listing does not turn a local model suggestion into an observation or confer scientific peer review. A negative result may be a valuable result. Synthetic/demo outputs are excluded from empirical result listings or marked as software demonstrations in a separate section. Never infer claims, authorship, DOIs, peer review, or acceptance records.

## Distinct status systems

Do not conflate the following independent dimensions:

| Dimension | Suggested labels |
| --- | --- |
| Problem triage | `candidate`, `curated`, `deferred`, `superseded`, `closed` |
| Research activity | optional attempt records: `planned`, `in_progress`, `completed`, `withdrawn` |
| Empirical outcome | `supportive`, `contradictory`, `null`, `inconclusive`, `not_evaluated` |
| Scientific assurance | evidence levels L0–L5 defined in [research protocol](RESEARCH_PROTOCOL.md); independently documented checks only |
| External dissemination | `not_publicly_deposited`, `deposited`, `preprint`, `submitted`, `externally_reviewed`, `accepted`, `published`, `corrected`, `retracted` |
| Portal moderation | `pending`, `listed`, `rejected`, `removed` |

`Curated` means a maintainer considers the specific question a reasonable candidate for study, not that its novelty or solvability has been proved. `Published` requires a verified venue record; a DOI alone does not establish peer review. A problem can be marked closed because it is answered by cited evidence, narrowed, superseded, inaccessible, or no longer appropriate. Record the closure reason and evidence; never mark it solved solely because a participant says so or a model scores its own analysis highly. Support corrections, disagreement, competing findings and retractions.

## Moderation and scientific integrity

- Initially support the reviewed benign empirical domains in the discovery registry (observational astronomy, hydrology, environmental-climate observations, ordinary energy/building measurements). A new proposed topic requires human scope review; no high-risk biological, weaponization, offensive cyber or unsafe experimentation tasks. Do not list operational or sensitive targets. Reject out-of-scope content instead of routing it to agents.
- Submissions are manual, attributable and rate-bounded; no unattended bulk AI-generated submissions. Provide a route to propose corrections without disclosing private data or making personal allegations.
- Verify cited records, dates, identifiers, licenses, and basic claim-to-evidence traceability before inclusion. Community review is catalogue curation, not replacement for external expert review or peer review. Clearly label the distinction.
- Review result packages for privacy, third-party rights and sensitive information before they enter a public repository. Never ask for private credentials, raw model conversations, personal data, or unlicensed full text. Link to original sources and licensed artifacts instead of republishing them indiscriminately.
- Preserve version and correction history where lawful and appropriate. Provide a moderation process for removal, unsafe links, abuse or rights concerns. Treat external text and downloads as untrusted.

## Implementation milestones

| Phase | Deliverable and acceptance |
| --- | --- |
| Portal P0 | Static public site (e.g. GitHub Pages), with reviewed versioned JSON/Markdown files and five existing candidate questions. Domain filtering, details, brief download, honest empty results view and contribution instructions. No accounts or backend required. |
| Portal P1 | Versioned problem-brief and result-manifest contracts, human-directed local import/export, validated catalogue files and manual pull-request moderation. Test duplicate IDs, unsafe/invalid records, claim labels, revision conflicts and privacy boundaries. |
| Portal P2 | A few actual reviewed pilot results with independent validation evidence where available, results index, external publication links, replication relationships and corrections. Never manufacture activity or seed fictional empirical findings. |
| Portal P3 | If there is meaningful adoption, consider optional contributor profiles, search, moderation queues and hosting. First evaluate abuse handling, authentication, data governance and maintenance costs. The personal lab must remain independent and usable offline. |

Suggested structure: `apps/portal/` for the static public web project and `catalog/` for the human-reviewed, public-only index. Keep the personal dashboard, database, agent execution, and provider credentials entirely outside the portal deployment. Public results may link to separate research repositories or established repositories instead of committing large datasets into the framework repository. Establish an explicit schema and review gate before taking submissions.

## Launch strategy and success criteria

Seed the initial catalogue with the five source-backed candidates already in `examples/opportunities.json`; verify their literature, data availability and links before promoting them from candidates. Show a small number of well-documented pilot studies rather than an inflated catalogue. Early success is one reusable brief, one inspectable result, one independent replication or correction, and a contribution workflow that does not require centralized compute. Evaluate whether people return to reuse data or reproduce findings; page views, model-token counts, leaderboard scores and numbers of generated manuscripts are not scientific impact.

See [discovery engine](DISCOVERY_ENGINE.md), [research protocol](RESEARCH_PROTOCOL.md), [publication](PUBLICATION.md) and [implementation handoff](ASTRA_HANDOFF.md) for the private-lab side of the interface.
