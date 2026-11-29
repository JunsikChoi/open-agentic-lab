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
The reviewed-results index starts empty. A rights-cleared result manifest,
moderation procedure and verified publication links are planned for P1/P2.
