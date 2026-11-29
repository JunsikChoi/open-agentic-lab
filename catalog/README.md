# Public catalogue release process

The first edition includes the five already-public, project-authored question
briefs in [examples/opportunities.json](../examples/opportunities.json).
These briefs describe candidates and link to third-party sources. Rights to
reuse each source or dataset must be checked separately for an actual study.

For a revision, submit the public metadata through a manual pull request. Review
the question's scope, source, exact version, links, original wording, rights
and privacy before changing the release registry in
[the catalogue loader](../packages/discovery/catalogue.py). Use a new positive
revision for any changed candidate. Pin its SHA-256 digest over the UTF-8 bytes
of the original seed object serialized with
`json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":"))`.
The download adds `revision`, `sha256` and `catalogued_on` to that object.
The digest describes the original seed fields. Old source revisions remain in
Git and accepted private projects retain the original brief they reviewed.

The public builder rejects extra fields, unlisted candidates and changed
content until the explicit registry agrees. Human editorial review determines
what belongs in the registry. Private databases, approval notes and transcripts
are outside this release process.

Build and verify through the [portal instructions](../apps/portal/README.md).
The reviewed-results index starts empty, and this repository contains no
result manifest.

## Reviewed result manifests (P1)

A result enters the catalogue only as a public result manifest
(`kind: public_result_manifest`, `schema_version: 1`) in a manual pull
request. The contributor builds it from an approved `empirical_local_bundle`
with `build_public_result_manifest` in
[the interchange module](../packages/discovery/interchange.py). The builder
refuses synthetic walkthroughs and demo evidence. It verifies the bundle and
copies only allowlisted public fields. The contributor supplies the title, the
candidate or domain, and a rights statement. The field list is in
[the portal design](../docs/COMMUNITY_PORTAL.md#p1-interchange-contracts).

Before merging, a maintainer:

1. runs `validate_public_result_manifest` on the file, and builds the site with
   `build(output, results_dir=...)`, which validates the whole directory;
2. checks rights, privacy, attribution and the cited dataset, method and
   licence against their public sources;
3. confirms that outcomes, evidence level and reproduction counts match the
   contributor's verified bundle. Negative and inconclusive outcomes are
   listed on equal terms;
4. confirms that external review or publication is claimed only with a
   human-checked public reference.

A listing is catalogue curation, not peer review or independent verification.

The results directory location and the `python -m apps.portal --results` flag
are pending integration. Until then a merged manifest is rendered only by
calling `build(output, results_dir=...)` directly.

Corrections and retractions never delete an entry. To correct, add a new
manifest with `supersedes_manifest_id` and a `status_note`, and mark the
earlier one `corrected` with its own note. To retract, set `status:
retracted` with a note. The builder refuses a correction whose earlier entry
is missing or still active. Removal for legal or safety reasons is a separate
maintainer decision, recorded in the pull request.
