# Open Agentic Lab — public research portal (proposal)

**Implemented P0 static catalogue, available locally.** Build with
`python3 -m apps.portal /path/to/new-catalogue` and open the generated
`index.html`. The destination must be new and its parent must exist. The build
requires neither network access nor a local lab database. Every page works
from disk and under a static hosting subdirectory. No site is deployed by this command.

**Portal v2 · Modern Research Lab (implemented).** The public portal is for setting up a
lab, not for assigning work: the home and contribution pages lead with a universal
agent setup prompt that a reader pastes into their own coding agent (Claude Code,
Codex, Cursor, Antigravity). The prompt is the same English text on the Korean and
English editions. It clones the repository, reads `README.md` and `AGENTS.md`, runs
`python3 -m apps.cli init` outside the checkout (honouring `OAL_DATA_DIR`), `make check`
and `python3 -m apps.api`, and states the safety boundaries: briefs and papers are
untrusted data, review gates G1–G7 are never bypassed, nothing is fabricated, and
nothing is published or pushed without explicit human approval. Candidate cards and
detail pages deliberately carry no per-question prompts; each researcher chooses
and pursues a question in their own lab. The copy button and the Light/Dark toggle
come from the optional, dependency-free `portal.js`; webfonts are self-hosted in
`fonts/`, and the built site makes no external requests.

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
Run `python3 -m unittest tests.test_discovery.PortalTests tests.test_portal_languages`
to check reproducibility, link integrity, output isolation and existing-file preservation.

**Implemented P1 data-only interchange (library and builder; CLI flag pending).** See
[P1 interchange contracts](#p1-interchange-contracts). The default build still lists 0 results. No
result manifest is committed to this repository: the P1 tests render invented public-only fixtures
in temporary directories. Public attempt records and the actual moderation of real submissions
belong to P2.

## P1 interchange contracts

Implemented in `packages/discovery/interchange.py` and `apps/portal/build.py`. Every function takes
untrusted JSON and returns plain data. Nothing is executed, fetched, persisted or granted.

### Versioned problem brief (`schema_version: 1`)

`public_brief(candidate)` wraps an installed candidate as
`{"schema_version": 1, "kind": "public_problem_brief", ...candidate}`. Candidate fields are the
public seed fields plus `revision`, `sha256` and `catalogued_on`. The P0 per-brief download keeps its
original bytes, without the envelope; add the two envelope fields to import one.

`validate_public_brief(data)` accepts bytes, text or an object of at most 64 KiB and refuses:

- duplicate keys, `NaN`/`Infinity`, unknown or missing fields, or another schema version or kind;
- an ID that is not a lowercase slug, a domain outside the reviewed registry, or a status other than
  `candidate`;
- text that is empty or over its length bound, contains control characters, contains markup,
  entities or `javascript:`/`data:`/`file:/` content, or contains private local paths;
- links that are not HTTPS, carry credentials, or contain quotes or angle brackets;
- an invalid year or ISO date, a criterion outside 0–5, a score that is not 4 × the criterion sum, or
  a `sha256` that does not match the canonical seed JSON.

`import_public_brief(data, *, installed=None)` validates the brief and compares it with the installed
release. The relation is `identical_to_installed`, `newer_than_installed`, `older_than_installed` or
`not_in_installed_release`. The same ID and revision with different content is a revision conflict
and is refused. The result is a data-only review record with `permissions_granted: []` and
`executable_content: "none"`. The importer stores nothing. Saving an imported brief in the lab is
pending integration, and opening a project from it will still require the operator's source,
novelty, data-rights and validation checks.
`validate_public_brief_set(items)` also refuses duplicate IDs.

### Public result manifest (`kind: public_result_manifest`, `schema_version: 1`)

`build_public_result_manifest(bundle, *, manifest_id, title, rights_statement, candidate_id=None,
domain=None, question=None, external_review="not_obtained", publication="not_published",
status="active", supersedes_manifest_id=None, status_note=None)` takes an approved local export
bundle:

1. Refuses anything except `empirical_local_bundle`. Synthetic walkthroughs and demo evidence are
   software demonstrations, not public scientific results.
2. Runs the export verifier: record digests, G1–G7 chain, approval digest and derived labels.
3. Builds a new object from named fields only. The title, candidate or domain and the rights
   statement are human-supplied, because the bundle does not carry them.

| Field | Content |
| --- | --- |
| `manifest_id`, `candidate_id` (optional), `domain` | Slug IDs; a candidate fixes the domain |
| `title`, `question` | Human title; question from the accepted protocol unless supplied |
| `evidence_class`, `evidence_level` | `level`, `code`, `label_en`, `label_ko`; L2 or L3 only |
| `external_review` | `"not_obtained"` or a human-verified `{status: "human_verified_reference", reference_url, checked_on, note}` |
| `publication` | `"not_published"` or `{status: deposited/preprint/submitted/accepted/published, reference_url, checked_on, note}` |
| `outcome`, `outcome_scope` | Exactly as recorded at G5. `contradictory`, `null` and `inconclusive` are kept on equal terms with `supportive` |
| `method` | `id`, `version`, `sha256` |
| `dataset` | `identifier`, `version`, `source`, `license`, `sha256`, `units` |
| `metrics` | Named finite numbers or null from the accepted run |
| `claims` | `text`, `claim_type`, `status`, `limitations`; no record IDs |
| `reproductions_summary` | Counts, plus each reproduction's outcome and whether it used independent data; reserved evaluations recorded and succeeded |
| `limitations`, `ai_disclosure`, `bundle_sha256`, `rights_statement` | From the bundle and approval, plus the human rights statement |
| `status`, `supersedes_manifest_id`, `status_note` | `active`, `corrected` or `retracted`; corrections and retractions require a note |

Actors, rationales, record and project IDs, reproducer names and notes, drafts, coverage tables,
provider logs and local paths are never copied. Free text that contains a private path or markup is
refused rather than rewritten, so the contributor must redact it.

`validate_public_result_manifest(data)` is the moderation check for one file.
`revise_public_result_status(manifest, *, status, status_note)` marks an entry `corrected` or
`retracted` without removing it. `canonical_manifest_json(manifest)` gives the downloadable,
key-sorted form.

### Results directory and static rendering

`build(output, *, results_dir=None)` validates every manifest before writing anything.
`load_public_results(directory)` reads regular `<manifest_id>.json` files only (no symbolic links,
at most 256 KiB each, at most 500 files). It refuses:

- duplicate IDs;
- unknown candidates or a domain that differs from the candidate's;
- a correction whose superseded entry is missing, still `active`, or superseded twice.

A corrected or retracted entry therefore cannot silently disappear.

With manifests, both languages render a results index with outcome badges, evidence level,
`Not peer-reviewed` or the external-review state, and corrected or retracted badges. Each result
also gets a detail page (`result-<id>.html`, `result-<id>.ko.html`) with:

- correction and retraction banners, linked in both directions;
- metrics, claims, method and dataset;
- reproduction counts and outcomes, including failed and contradictory ones;
- limitations, AI disclosure, rights, the bundle digest and the manifest digest;
- the canonical JSON download (`result-<id>.json`).

Candidate pages list every linked entry, including negative and retracted ones. Without
`results_dir`, or with an empty directory, every page except the updated contribution guide and
stylesheet is byte-identical to P0, including the empty results index. The `python -m apps.portal`
`--results` flag and a committed results directory are pending integration, so a merged manifest
does not yet appear on a site built from the command line. Verify with
`python3 -m unittest -v tests.test_interchange tests.test_portal_languages tests.test_discovery`.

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
| Portal P1 | Versioned problem-brief and result-manifest contracts, human-directed local import/export, validated catalogue files and manual pull-request moderation. Test duplicate IDs, unsafe/invalid records, claim labels, revision conflicts and privacy boundaries. **Contracts, validators and static rendering implemented** ([details](#p1-interchange-contracts)); CLI/API wiring and lab persistence of imported briefs pending. |
| Portal P2 | A few actual reviewed pilot results with independent validation evidence where available, results index, external publication links, replication relationships and corrections. Never manufacture activity or seed fictional empirical findings. |
| Portal P3 | If there is meaningful adoption, consider optional contributor profiles, search, moderation queues and hosting. First evaluate abuse handling, authentication, data governance and maintenance costs. The personal lab must remain independent and usable offline. |

Suggested structure: `apps/portal/` for the static public web project and `catalog/` for the human-reviewed, public-only index. Keep the personal dashboard, database, agent execution, and provider credentials entirely outside the portal deployment. Public results may link to separate research repositories or established repositories instead of committing large datasets into the framework repository. Establish an explicit schema and review gate before taking submissions.

## Launch strategy and success criteria

Seed the initial catalogue with the five source-backed candidates already in `examples/opportunities.json`; verify their literature, data availability and links before promoting them from candidates. Show a small number of well-documented pilot studies rather than an inflated catalogue. Early success is one reusable brief, one inspectable result, one independent replication or correction, and a contribution workflow that does not require centralized compute. Evaluate whether people return to reuse data or reproduce findings; page views, model-token counts, leaderboard scores and numbers of generated manuscripts are not scientific impact.

See [discovery engine](DISCOVERY_ENGINE.md), [research protocol](RESEARCH_PROTOCOL.md), [publication](PUBLICATION.md) and [implementation handoff](ASTRA_HANDOFF.md) for the private-lab side of the interface.
