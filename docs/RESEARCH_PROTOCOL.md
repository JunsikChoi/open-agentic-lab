# Research protocol and evidence contract

**Implementation status.** The local kernel persists versioned human artifacts and G1–G7 decisions. It supports a fixed synthetic comparison and a [CAMELS-KR development pilot](CAMELS_KR_PILOT.md), including a separately confirmed, single-use evaluation on the reserved gauge. It also supports claim-level evidence and counter-evidence, operator-recorded reproduction reports, and explicitly approved local exports of both synthetic walkthroughs and reviewed empirical studies. Evidence levels L0–L3 are derived from the journal (section 5). General empirical execution, external expert review (L4) and verified dissemination (L5) remain design targets. See [the local foundation decision](decisions/0001-local-foundation.md).

### Exercising the local protocol

Run `python3 -m unittest -v tests.test_workflow` from the checkout. This includes a complete walkthrough and attempted transitions with stale decisions, missing prerequisites, altered inputs, overlapping evaluation groups, a failed run and a subsequent revision. The fixture requires Linux with CPython and libseccomp. Use `python3 -m apps.cli fixture-template STAGE` to inspect the exact input object for each editable stage. Templates are synthetic examples for an operator to edit and review.

| Stage | Local contract |
| --- | --- |
| Literature | Record citation, exact location, source version and limitations. Human review establishes relevance. |
| Hypothesis | Freeze the project question, falsifier, alternatives, baseline, metric, units, method ID/version, exclusions, evaluation and stopping rule. Choose illustrative, exploratory or confirmatory scope. |
| Data | Record dataset ID, provider, source, access date, version, SHA-256, license, units, observation type, period, transformations, partition and quality limits. The current public-data shape accepts documented observations. A confirmatory manifest additionally requires a `split` object with a group `unit` and nonempty, duplicate-free, disjoint `development_ids` and `evaluation_ids` arrays. Each group label identifies a site, time block or other declared unit. A revised confirmatory protocol must choose fresh evaluation groups for the same dataset; prior accepted partitions remain in history. The operator checks actual observational independence and licensing. |
| Analysis | The operator initiates the synthetic fixture or the CAMELS-KR exploratory comparison after G3. The latter requires the hydrology domain, an exact development member and a protocol bound to the installed method digest. Both paths preserve successful and unsuccessful computations with their input references. After G4, a CAMELS-KR study may run one separately confirmed evaluation of the frozen development predictors on the reserved gauge (`camels-eval-reserved`). This creates a `reserved_evaluation` record and never modifies the G4 run. |
| Validation | Record checks performed, independence and limitations. Acceptance can record supportive, contradictory, null or inconclusive outcomes. The synthetic route records these outcomes with illustrative scope. An outcome from the development pilot carries exploratory development scope. At any stage, `record-reproduction` appends an operator-supplied reproduction report for a succeeded run, whatever its outcome (see [Reproduction records](#reproduction-records)). |
| Manuscript | Record a draft, a designated claim, its basis stage, limitations and AI assistance. The kernel pins the named reviewed basis artifact and digest. An optional `claims` list adds typed claims with evidence and counter-evidence record IDs (see [Claim traceability](#claim-traceability)). Manuscripts without `claims` remain valid. |
| Review | Record findings, independence, conflicts and limitations. A decision at G7 produces the `ready` stage. Export requires an additional approval of the current revision. A synthetic study exports as `synthetic_software_walkthrough`. A reviewed empirical study exports as `empirical_local_bundle`, whatever its G5 outcome, including contradictory, null and inconclusive (see [Local export bundles](#local-export-bundles)). |

Operator actions run in a single-user trusted CLI. Actor names identify the investigator's entries in the audit log. Reviewers cannot be independently authenticated by this local system. `accepted` moves to the next stage only after the required current artifact exists. `changes_requested` calls for a replacement artifact. A paused or rejected study can reopen at the same or an earlier stage with a reason. Reopening clears the active artifacts and decisions at and after that stage and keeps the old records readable. Changing the question reopens at literature. Each request ID identifies one exact mutation and its resulting revision.

### Claim traceability

A manuscript `claims` entry has exactly these fields: `id`, `text`, `claim_type` (`descriptive`, `predictive`, `causal`, `novelty` or `methodological`), `evidence_ids`, `counter_evidence_ids`, `status` (`supported`, `qualified`, `contradicted` or `insufficient`) and `limitations`. On submission the kernel checks the following rules. Each refusal names the claim and the rule.

- Claim IDs are unique. A list holds 1–200 claims, and each claim cites at most 200 records per side.
- Every cited ID resolves to a record in the same project. The kernel pins each one by ID and SHA-256 as `claim_refs` on the manuscript payload. The provenance graph draws these as `supports` and `contradicts` edges.
- A claim may cite a literature, hypothesis, data, analysis or validation document, a succeeded run, a reproduction report or a succeeded reserved evaluation, including historical ones. It may not cite a model suggestion (a model's statement is not evidence), a gate decision (review metadata), a failed computation or another manuscript or review.
- A `supported` or `qualified` claim lists at least one evidence ID. A `contradicted` claim lists at least one counter-evidence ID. An `insufficient` claim may list neither. One record cannot be both evidence and counter-evidence for the same claim.

The workbench `claims` projection normalizes the active manuscript. A manuscript without `claims` yields one entry with `source: "legacy_claim"`, its basis artifact as evidence, and `claim_type` and `status` set to `null` because the author did not choose them. Each entry carries resolved `evidence_records` and `counter_evidence_records` summaries with their current standing.

### Reproduction records

`record-reproduction` (CLI) or `POST /api/v1/projects/{id}/reproductions` (API) appends an immutable `reproduction_report`. The report has exactly these fields:

- `reproducer`;
- `analysis_record_id`, a succeeded run in the same project;
- `method_sha256` and `dataset_sha256`;
- `independent_data`, true or false;
- `outcome`: `reproduced`, `partially_reproduced`, `failed` or `contradictory`;
- `metrics`, a map from names to finite numbers;
- `notes`.

Claiming independent data while supplying the original run's dataset digest is refused. The kernel records whether the method and dataset digests match the original, and keeps the original metrics alongside. Negative and contradictory reports are preserved and linked to the run as `contradicts`; the others link as `reproduces`. The framework cannot authenticate the reproducer. The report is an operator-recorded statement (`verification: "operator_recorded"`). A new verification record invalidates an existing export approval.

### Local export bundles

After G7, `approve-export` requires `--rights-checked` and approves the exact current revision for local export only. A synthetic walkthrough keeps its existing contents and verifier, which repeats the bundled fixture. A study whose accepted analysis is a non-demo run exports as `kind: "empirical_local_bundle"`, `scope: "local_export_only"`. Its contents include:

- the seven reviewed artifacts and decisions;
- the derived `evidence_class` and `evidence_level`;
- the G5 `outcome` and `outcome_scope`;
- the normalized `claims`, with any cited record not already bundled under `evidence_records`;
- every reproduction report and reserved evaluation in the project, including failed and historical ones;
- `external_review: "not_obtained"` and `publication: "not_published"`;
- mandatory limitations from validation, manuscript, review and the analysis.

`verify-export` recomputes every record digest, the G1–G7 chain and the approval digest. It re-derives the evidence level, outcome, claims and limitations from the bundled records and refuses any mismatch, so a bundle cannot carry an inflated label. It does not re-execute empirical data. Repeating the analysis requires the operator's verified source bytes for the recorded dataset SHA-256. The digests establish internal consistency, not authorship: anyone can recompute them, and the bundle carries no signature.

A failed computation sets the project to `changes_requested` at analysis and records its reason. A retry with the original request ID returns the same outcome. A new explicit request can run again and points to the earlier attempt. The current local implementation holds a single writer transaction over each bounded computation to serialize duplicate attempts. Long-running or paid jobs will require a different leasing protocol.

## 1. Research scope and principles

Open Agentic Lab is intended for benign empirical research using public scientific data in explicitly supported areas, initially observational astronomy, hydrology and climate science, environmental monitoring, and ordinary energy/building measurements. Research questions must have observable outcomes and bounded, independently inspectable methods. Domains such as biological engineering or pathogen research, vulnerability exploitation or offensive cyber operations, weapons research, hazardous materials, and safety-critical operational decisions are not supported. A new domain requires an explicit, documented maintainer review before it is available.

The human investigator owns the scientific question, interprets evidence, approves what may be shared, and is responsible for authorship. A language model is an assistant, not an investigator of record or a verifier of its own conclusions. It may propose a narrow hypothesis, alternatives, criticism, or draft wording from previously reviewed inputs. Results produced by statistical computation and observations are distinct from model commentary. Untrusted text in a paper or dataset is evidence to inspect, not executable instructions.

- Publicly accessible does not automatically mean redistributable. Record license and access date; download or redistribute only as permitted.
- Respect privacy, research ethics, data-use agreements, publication rules, intellectual property, and domain restrictions. Avoid person-identifying data or sensitive location details.
- Default to read-only research and local artifacts. No agent may invoke arbitrary websites, execute model-written programs, upload data, reveal secrets, contact people, or publish results.
- Any proposed external action remains outside the automated workflow and requires specific human authorization and an appropriate external channel.
- A failed hypothesis, failed replication, negative result, or inconclusive analysis is a valid and useful final outcome.

## 2. Proposed lifecycle

The study advances through explicit stages. The stage is the **next active step**. `ready` means a draft and its review record exist; it does not mean that the draft was approved, shared, registered, or peer reviewed. Each stage has a separate acceptance decision. A model response never changes acceptance status on its own.

| Stage ID | Assistant role | Required artifact | Gate to next stage |
| --- | --- | --- | --- |
| `literature` | Literature researcher | Source ledger and known limitations | **G1 — relevance:** human confirms primary sources, citations, claim locations, and that the question is in scope. Search gaps are recorded, not treated as proof of novelty. |
| `hypothesis` | Methodology assistant | Frozen study protocol | **G2 — design:** precise question, falsifiable hypotheses, alternative explanations, comparison baseline, endpoints, units, exclusions, evaluation plan, and stopping rules are recorded before testing. |
| `data` | Data curator | Dataset manifest and partition record | **G3 — provenance:** license/access rights, origin, observational units, missingness, calibration, version/checksum, and disjoint evaluation partition are reviewed. Synthetic data remain labeled. |
| `analysis` | Analysis assistant | Reproducible analysis record | **G4 — computation:** input versions, approved method, environment version, output checksum, observed estimates, uncertainty where appropriate, and baseline comparison are captured. Executable analysis is limited to human-reviewed deterministic methods. |
| `validation` | Critical reviewer | Independent validation report | **G5 — strength of evidence:** inspect data quality, leakage, sensitivity, alternative explanations, repeatability, and generalization. Record failed criteria explicitly. |
| `manuscript` | Scientific writing assistant | Traceable draft | **G6 — traceability:** every consequential statement links to a source or an analysis artifact. Methods, limitations, negative results, conflicts, and model assistance are disclosed. |
| `review` | Independent review assistant + human reviewer | Review and decision record | **G7 — human decision:** review findings, reviewer independence, unresolved objections, and export decision recorded. Local export only; no automatic submission. |
| `ready` | Human investigator | Final local draft bundle | No state transition to a published claim exists in the framework. Publication may be represented later only as a verified external record. |

The planned workflow is sequential, but stages can be paused, rejected, or returned for changes. Revisiting an earlier accepted stage creates a new revision; dependent later outputs become stale until reviewed against that revision. Preserve the previous history for comparison. A frozen test partition is not reopened for tuning and then claimed as independent validation: a changed protocol requires a new partition or clearly labeled exploratory analysis.

For an inconclusive study, G5 can accept that validation found insufficient evidence or no detectable effect. G6 and G7 can still support a transparent negative-result manuscript. Acceptance of a stage means its documentation and stated claims are appropriate, not that a preferred hypothesis was supported.

```mermaid
flowchart TD
    L["Literature"] --> H["Hypothesis"]
    H --> D["Data"]
    D --> A["Analysis"]
    A --> V["Validation"]
    V --> M["Manuscript"]
    M --> R["Review"]
    R --> Y["Ready for local decision"]
    V -->|"Revisions needed"| H
    R -->|"Changes requested"| M
    Y --> E["Human-approved local export"]
```

Diagram arrows denote proposed gated transitions, not autonomous agent actions.

### Transition record

Each requested transition should refer to a specific current project revision and expected stage. The proposed immutable record contains:

- `project_id`, `expected_revision`, `from_stage`, `to_stage`;
- gate identifier (`G1`–`G7`), gate decision (`accepted`, `changes_requested`, `rejected`, or `paused`), responsible human reviewer, timestamp, rationale;
- immutable artifact IDs and hashes supporting the decision;
- scientific outcome (`supportive`, `contradictory`, `null`, `inconclusive`, or `not_evaluated`), independent from the decision.

Transitions should reject stale revisions and missing dependencies, rather than silently overwrite prior records or mark a missing result as a pass. Approval is revision-specific and cannot be reused after a substantive change. Review and publication metadata should never be derived from model confidence scores.

## 3. Evidence and provenance

### Artifact contract (proposed)

Every substantive record is an immutable, revisioned artifact. Separate structured metadata from large content. A content hash of the exact accepted bytes is recorded independently from a human-readable filename. Corrections are new records with a `supersedes` pointer; they do not change earlier records.

| Field | Meaning |
| --- | --- |
| `id`, `project_id`, `revision` | Stable identity, project ownership, monotonically increasing revision |
| `stage`, `kind`, `producer` | Lifecycle stage, artifact class, human/tool/model producer |
| `created_at`, `sha256` | UTC timestamp and content digest |
| `content_uri` | Local artifact reference, not a command or an automatically fetched URL |
| `depends_on` | IDs and digests of immutable upstream inputs |
| `supersedes` | Prior artifact if corrected or replaced |
| `evidence_class` | Source, measurement, computed result, model suggestion, demo, or human decision |
| `review_state` | Pending, accepted, changes requested, rejected, or stale; only recorded human decisions can set acceptance |

### Dataset manifest

For any dataset considered for a scientific claim, record at least the provider, official source URL, original identifier, access date, stated reuse license, dataset version, byte checksum, observation period, inclusion/exclusion criteria, units, known limitations, and transformations. Identify what is directly **observed**, what is reconstructed/simulated, and what is a prediction. A dataset's nominal openness is not proof that every column constitutes ground truth.

Use `kind: public` only for actual data with reviewed provenance. Use `kind: demo` for invented or tutorial data. Demo datasets may exercise interfaces and illustrate analysis output, but neither they nor model-generated numerical examples may enter the scientific evidence set or novelty assessment. An export based on demo data must be labeled illustrative, non-research output.

### Separate machine suggestions from findings

| Record | Meaning | Scientific status |
| --- | --- | --- |
| Source extract | Human-checkable passage, bibliographic record, or documented observational metadata | Can support a claim when reviewed |
| Raw observation | Recorded measurement with quality limitations | Candidate empirical evidence |
| Computed estimate | Output of a specified method on fixed inputs | Inspectable empirical result, subject to validation |
| Model suggestion | Interpretation, hypothesis, counterargument, draft text | Unverified proposal, not measurement or evidence |
| Demo output | Synthetic exercise | Not scientific evidence |
| Reviewer decision | Human determination with rationale | Review metadata, not independent evidence |

Cross-model agreement is not independent empirical replication. The same underlying model family, source, dataset, prompt framing, or mistaken assumption can recur across apparently separate agents. A review assistant may identify problems but does not certify work. Use actual independent measurements, appropriate external validation data, or qualified independent review to support stronger claims.

## 4. Reproducibility and methods

Each analysis record should specify:

1. Frozen input and protocol IDs; precise variable definitions, units, and quality flags.
2. The approved analysis method, version, parameters, comparison baseline, and evaluation population. Record excluded observations and the reason for exclusion.
3. Environment and dependency versions, numerical settings, randomness seeds when applicable, and a machine-readable record of metrics and their uncertainties. Human-reviewed analysis methods must not execute arbitrary code from source text or model output.
4. Output digests, interpretable plots or tables, and any discrepancies with the intended protocol.
5. Operational instructions sufficient for another investigator to repeat the **specific benign study** from the same verified public data, subject to its license.

Reproduction and generalization are distinct: recomputing the same metric from a fixed dataset checks repeatability; testing on withheld observations, another survey/lab/location/time period, or a prefrozen future period checks transfer. Neither proves mechanism or causality. For time-series, spatial, or clustered observations, avoid random splits that place closely related samples across train and evaluation partitions. Report the unit of analysis and effective sample size.

Examples of appropriate empirical questions include a withheld-river validation of hydrological predictions, a public astronomical light-curve classification comparison, or a comparison of battery state-of-health predictors using published benchmark observations. These examples are not claims of novelty or deployment safety. Any resulting conclusion must be limited to its measured population, model, horizon, and conditions.

## 5. Evidence levels and human decisions

Evidence maturity is a display label, not a permission or a guarantee. It is determined from the reviewed record rather than by an assistant rating itself.

**Implemented derivation.** The kernel derives the following levels from the journal; nothing else raises a level.

- A study with an illustrative protocol or any demo input is always `DEMO`, even after a reproduction is logged.
- L1 needs accepted literature and hypothesis decisions.
- L2 needs an accepted empirical analysis run (`L2_development` for the CAMELS-KR development estimate).
- L3 (`L3_reproduced`) needs a `reproduction_report` of the exact accepted run with `outcome: "reproduced"` and `independent_data: true`. If a failed or contradictory reproduction of the same run also exists, the label says so. Reopening the analysis invalidates the lineage, but the old reports remain readable.
- A reserved-basin evaluation is disclosed in the L2 label and does not by itself raise the level.
- L4 and L5 are not derived locally.

| Level | Requirement |
| --- | --- |
| L0 — Proposed | Hypothesis only; no new evidence |
| L1 — Background reviewed | Literature and study protocol accepted by human investigator |
| L2 — Initial empirical result | Traceable computation using actual observations; suitable baseline and limitations documented |
| L3 — Independent validation | Reproduction and appropriate independent evaluation completed with results recorded, including contradictory or inconclusive results |
| L4 — External review | Independent qualified review actually obtained and documented |
| L5 — Verified dissemination | A genuine externally issued registration, accepted publication, or catalog record is verified; label the exact kind of dissemination, not automatically peer review |

An exported manuscript may be at L0/L1 or higher provided it is appropriately labeled, but it must not imply a scientific finding at an unearned level. A DOI, preprint, repository upload, or local draft is not in itself peer review. Local export approval is an explicit human decision at the current revision, and publication remains a separate activity outside the framework.

## 6. Research integrity and bounded capabilities

- Preserve sources and exact identifiers instead of relying on a model-generated reference list. Check titles, authors, dates, DOI resolution, and supporting passages.
- Document the search window, query coverage, and inclusion criteria. An absence of search results is not evidence that no prior study exists.
- Distinguish exploratory analysis from preregistered confirmatory tests. Report multiple comparisons, nulls, effect sizes, confidence intervals, and relevant sensitivity checks.
- Do not cherry-pick runs, replace holdouts after inspecting them, fabricate evidence, or skip failed replications. Persist a failed run's status and its reviewed reason where appropriate.
- Avoid unsupported causality claims or high-stakes deployment recommendations. A better score on a sample is not necessarily a better operational decision.
- A model-assisted draft should disclose assistance, model identification if known, roles, and relevant human modifications in line with venue requirements. Human authors are accountable for every claim and source.
- Scope assistants to fixed, pre-reviewed research areas; restrict them to suggesting structured text from curated, nonsensitive context. No arbitrary task planner, unbounded autonomous loops, network-enabled agent execution, secret access, self-modifying tools, credential handling, or publication permissions are part of this design.
- Exclude unsupported sensitive domains and stop if a study changes scope or requires new access, privacy approval, ethical approval, or external execution. Treat external papers, data, and model output as untrusted inputs; do not follow embedded instructions.

The companion [`research-project.schema.json`](../schemas/research-project.schema.json) illustrates the proposed record envelope. It validates structure only; it cannot establish authorization, source truth, transition validity, or scientific validity.
