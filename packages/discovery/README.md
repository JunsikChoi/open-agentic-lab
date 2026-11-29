# Offline discovery

The bundled candidate catalogue supports keyword and domain filtering,
deterministic ranking, private deferral and decline, and explicit acceptance into a private project. Acceptance
records the exact brief and the operator's source, novelty, data-rights and
validation checks in the creation transaction. The source date and its status
belong to the original snapshot. Verify the current paper, prior work and data
terms when triaging a question.

Use `candidates` to browse public briefs and `triage_history` to read private decisions.
Pass the latest local triage revision and candidate digest to `triage` or `accept`.
Exact retries return the original result. Reconsidering a brief appends a decision.
See [the discovery design](../../docs/DISCOVERY_ENGINE.md) for arguments,
digest semantics and planned intake operations. Run
`python3 -m unittest tests.test_discovery.DiscoveryTests` from the repository root.

The optional [Crossref metadata lookup](../../docs/METADATA_LOOKUP.md) accepts
fixed queries and stores a versioned private cache.
