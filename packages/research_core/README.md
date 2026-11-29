# Research core

The local storage service in `store.py` persists projects and their revision history. Open a lab with `Store(directory)` on a trusted POSIX host. Choose a private directory outside the source checkout. New lab directories use mode 0700 and the database file uses 0600. Existing paths with group or public permissions are rejected. Each directory is a separate lab and there is no automatic synchronization.

| Operation | Contract |
| --- | --- |
| `create_project` | Validates the scope and writes revision 1, including the operator and optional origin snapshot. |
| `project(id, revision=None)` | Returns the current or exact historical project snapshot. |
| `projects()`, `records(id)` | Return current project snapshots and the project's records in insertion order, respectively. |
| `triage_history(candidate_id)` | Returns immutable local candidate reviews in decision order. |
| `decide_candidate` | Trusted discovery service operation. Checks the local review revision and appends one decision. Acceptance also creates the project in the same transaction. |
| `mutate` | A trusted domain command receives the current snapshot and ordered history, then returns project field updates and new immutable records. The store commits all changes together. |

The workflow owns gate policy. The storage transaction owns conflict detection. Each successful project mutation writes one project snapshot, one or more journal entries, and the result reference for the request ID under a single write lock. Request IDs are lab-wide. Identical retries return the original snapshot. Reusing an ID with different inputs or writing against a stale revision raises `Conflict`. Failed attempts roll back all partial writes.

Record digests are SHA-256 of the payload's canonical UTF-8 JSON (sorted keys, compact separators, literal Unicode, finite numbers). Project and record IDs distinguish entries with identical payloads. Structured objects are limited to 1 MiB each. This store targets small private labs and reads history in memory for workflow validation. Large binary artifacts and multi-operator access need additional storage and access designs.

SQLite's application ID identifies the journal and `PRAGMA user_version` identifies the schema. The initial journal uses schema version 1. Version 2 adds a private, append-only candidate decision table. On upgrade, existing accepted briefs are indexed in their original creation order; their projects and idempotent request receipts are preserved. Schema creation and migration run transactionally. Foreign databases and unsupported future versions are refused. Back up the whole private lab while all writers are stopped before upgrading.

Run the storage tests with `python -m unittest -v tests.test_store`. They cover restarts, digest stability, concurrent writers, historical retries, rollback, schema compatibility and private storage separation.
