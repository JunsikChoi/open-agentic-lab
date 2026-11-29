# Research dissemination

The system prepares traceable packages for the human investigator. It is not a publisher, preprint service, journal or peer reviewer. Export is a local operation; a reviewer explicitly authorizes any external sharing outside the lab.

## Implemented local export bundles

The CLI and local dashboard support private JSON bundles for both completed synthetic walkthroughs (`kind: synthetic_software_walkthrough`) and reviewed non-synthetic empirical studies (`kind: empirical_local_bundle`, including contradictory, null, and inconclusive G5 outcomes). A human first accepts G1–G7. A separate `approve-export` command names the exact current revision, records the operator and rationale, and requires confirmation that rights and privacy were checked. Export reads a consistent snapshot and checks the digest of the approved bundle. Reopening the project or recording a new reproduction/reserved evaluation invalidates that revision's authorization.

The package carries the current frozen artifacts and matching G1–G7 decisions, input references, method/environment versions, metrics and outcome, limitations, manuscript text and claims, the SHA-256 of its UTF-8 bytes, and verification instructions. Empirical bundles also carry derived `evidence_level`, all recorded `reproductions` and `reserved_evaluations` (including failed or conflicting ones), cited historical evidence records, `external_review: not_obtained`, and `publication: not_published`. The bundle digest uses compact, key-sorted UTF-8 JSON of the `contents` object with unescaped Unicode. Review the actual included text, including actor names and decision rationales, before making an export. The top-level approval is included so another reader can verify which exact contents the operator selected.

The export verifier re-runs the ten-row synthetic method for `synthetic_software_walkthrough` bundles (`evidence_class: demo`, `empirical_outcome: not_evaluated`). For `empirical_local_bundle`, the verifier checks every record digest, the G1–G7 chain, approval digest, and re-derives evidence level, outcome, claims and mandatory limitations from the bundled records while explicitly stating that empirical data were not re-executed. External review, archive deposits, public catalogue release and venue submission remain manual activities.

A recipient with a trusted checkout can check a saved bundle offline:

```bash
python3 -m apps.cli verify-export --input BUNDLE.json
```

The verifier checks ownership, immutable record digests, the G1–G7 sequence, upstream references, frozen dataset/method identity, the manuscript digest and approval's contents digest. It runs the installed fixed fixture and compares its manifest, method hash, row count, metrics and limitations. It reports Python/environment differences separately. For a direct comparison, run `python3 -c 'import json; from workers.fixture import run_fixture; print(json.dumps(run_fixture(), indent=2))'`. Compare its `dataset_sha256`, `method.sha256`, `row_count` and `metrics` with `contents.stages.analysis.artifact.payload.result` in the JSON bundle.

Bundle hashes establish internal consistency. An investigator can edit text and regenerate hashes, so reviewer identity, source truth and acquisition rights require separate verification. Reproducing the ten synthetic rows exercises the installed software. The verifier selects no input file, method, command or network location from the bundle.

Run `python3 -m unittest -v tests.test_workflow` to verify acceptance, scoped export approval, digest matching and rejection of a stale approval after rework.

## Before analysis

Where appropriate, prepare a study protocol with research question, falsification criteria, datasets, exclusions, baselines, metrics and evaluation splits. The investigator can separately register a frozen protocol on a service such as [OSF](https://osf.io/). Record the identifier and registration date only after human verification. A retrospective plan is labeled retrospective.

## Manuscript and reproducibility bundle

The planned local export contains:

| Component | Contents |
|---|---|
| Manuscript | Title, abstract, related work, methods, results, limitations, references, data/code availability, authorship and AI assistance disclosure |
| Claim ledger | Claim IDs, source references or computation artifacts, counter-evidence, review decisions and qualification |
| Protocol | Frozen or revised plan, timestamps, deviations and exploratory/confirmatory status |
| Dataset manifest | Origin, release/version, terms, access date, content digests, units and licensed retrieval instructions |
| Computation record | Approved script/notebook references, environment, metrics, random seeds when relevant, splits, logs and output hashes |
| Validation record | Baseline comparison, independent checks (if actually performed), unsuccessful results and unresolved issues |
| Sharing checklist | Copyright/licensing, privacy, consent if relevant, attribution, venue rules, reviewer status and operator approval |

Synthetic data and unverified suggestions are conspicuously labeled; they cannot support empirical findings. Include rights-cleared data only, otherwise include lawful instructions for obtaining the originals. Preserve results that disconfirm the hypothesis. Never invent authors, DOIs, citations, registrations or acceptance records.

## Manual release decisions

The operator selects a destination after reviewing scope, integrity and licensing. A local package might be released via [Zenodo](https://zenodo.org/) or a domain-approved repository, submitted manually for specialist review, or kept private. A repository DOI identifies deposited material; it does not establish peer review. Before a journal or conference submission, read that venue's current AI-assistance, authorship, ethics and data-sharing policies and obtain any needed expert review. Do not mass-submit drafts or contact scholars automatically.

Keep separate state labels: `local_draft`, `approved_for_export`, `externally_deposited` (verified identifier), `submitted` (verified record), `externally_reviewed` (review evidence), and `accepted` or `published` (verified venue decision). The software must not infer any external state from its own model reviewers or an exported PDF.

