# Research dissemination (proposal)

The system prepares traceable packages for the human investigator. It is not a publisher, preprint service, journal or peer reviewer. Export is a local operation; a reviewer explicitly authorizes any external sharing outside the lab.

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

