# Contributing to Open Agentic Lab

We welcome improvements that make reproducible, responsible empirical research more accessible: better documentation, tests, vetted public data references, clearer provenance, bounded analyses, accessibility, and narrowly scoped benign research examples.

## Get started

1. Clone or fork the source and create a feature branch.
2. Use Python 3.11 or later. Keep the default workflow usable without network calls, model keys, or third-party dependencies.
3. Read `AGENTS.md`, the design documents and `docs/ASTRA_HANDOFF.md`. Review accepted decisions under `docs/decisions/` before changing interfaces.
4. Run `make check` on Linux. For linting with Ruff installed, run `make lint`. Add tests for broken gates, retry behavior and changes to provenance or public boundaries.
5. Create a pull request describing what changed, why, tests performed and any scientific limitations or new trust boundaries.

Do not commit local database files, raw private data, uploaded unpublished research, credentials, personal information, generated secrets, or machine-specific configuration. Test with synthetic fixtures or data explicitly cleared for redistribution. Link to external sources instead of republishing them without permission.

## Research and implementation standards

- Separate a proposed claim from an actual observation, a model suggestion, and a deterministic result.
- Cite primary literature and the official data access location. A promising research question is a lead, not a guarantee of novelty.
- Clearly distinguish demonstration data from actual empirical observations. Do not write paper-like conclusions that claim more than the supporting results establish.
- Include expected input/output, positive and negative cases, and any known failure modes in tests.
- Favor bounded, inspectable data handling and deterministic evaluation over general-purpose automation. Model suggestions must be labeled as unverified and do not confer independent validation.
- Keep external actions and sharing under manual investigator control. Do not add automatic publication, arbitrary external tool access, or arbitrary generated-code execution.
- Add only benign, non-sensitive research domains. No offensive cyber activities, weapons, harmful biological work, personal surveillance, or other unsafe applications. Review changes that enlarge external access, computation, or data handling as boundary changes, not routine features.

## Scientific datasets and contributions

For a proposed new empirical question, include the question, the observed research limitation and its source, the accessible data reference, terms or access requirements, a measurable result, a suitable comparison, independent validation plan and limitations. Provide a safe reproducible example if possible. Reviewers should be able to evaluate the suitability of the claim without needing privileged access or a model-generated summary.

Avoid overstating authorship, publication status or expert validation. When sharing original research separately from the software, credit people and sources, disclose AI assistance appropriately, and follow the venue's rules.

## License

By contributing to the framework, you agree that your contribution is available under the [MIT License](LICENSE). Only contribute material that you have the right to license. Third-party datasets, publications, software, and models may have different terms; document those separately.
