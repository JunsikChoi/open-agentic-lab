# Operate a private lab

Use a trusted Linux computer with Python 3.11 or later. For the synthetic computation, use CPython and the system's libseccomp.so.2. The installation needs no model account. Work from the repository root or use the installed `oal` entry point. Each command returns JSON. A local operator name is an attribution on a trusted host, not an authenticated identity.

## Inspect a new workspace

```sh
export OAL_DATA_DIR="$HOME/.local/share/open-agentic-lab"
python3 -m apps.cli init
python3 -m apps.cli list
python3 -m apps.cli candidates --domain hydrology
python3 -m apps.api --port 8766
```

Visit [the dashboard](http://127.0.0.1:8766/) in the same computer's browser. A blank project list is expected at first. Stop the server with Ctrl+C or keep it open and use a second terminal for writes. The data directory must be private to your user and outside this checkout.

## Check bibliographic metadata

`python3 -m apps.cli metadata hydrology` reads the private cache. Add `--refresh` to explicitly send the reviewed public hydrology query to Crossref. The output includes the returned DOI metadata, snapshot revision, retrieval time and freshness. Inspect a prior successful lookup with `--snapshot N`. A failed refresh records the failure and preserves the last successful snapshot. A human checks the source and its relationship to the question before citing it.

## Open a project

For a project you scope yourself, select one of the enabled domains and supply the question. For the walkthrough, create a project dedicated to a synthetic fixture.

```sh
python3 -m apps.cli create --title "Synthetic baseline check" --domain energy_data \
  --question "Can I reproduce the two errors in the ten tutorial rows?" \
  --actor operator --request-id create-tutorial-1
```

Copy the returned project ID into the shell variable `project`. Every mutation also needs the revision you inspected, the operator and a unique request ID. An identical retry returns the original result. Reusing its ID with changed input or acting on a stale revision produces a conflict. Refresh with `python3 -m apps.cli show "$project"` before a new decision.

To begin a real private investigation from the offline catalogue, inspect a candidate, record your checks in a private JSON file under the keys `source`, `novelty`, `data_rights`, and `validation`. Each value is your written finding. Use `accept CANDIDATE_ID --sha256 DIGEST --checks FILE --actor NAME --reason REASON --request-id ID`. This stores the exact brief and notes. For the streamflow candidate, follow the [CAMELS-KR pilot](CAMELS_KR_PILOT.md) to verify the exact development data and prepare the human-reviewed study documents. To defer or decline a seed without creating a project, use `triage CANDIDATE_ID deferred` or `declined` with `--sha256`, `--triage-revision`, `--reason`, `--actor` and `--request-id`. Start at local triage revision 0. Inspect `triage-history CANDIDATE_ID` before reconsidering a prior decision. Pass the current local triage revision on acceptance.

## Submit and review each stage

The examples below assume a fresh tutorial project at revision 1. Generate the first template in the private lab, read it, and edit the document to match what you actually inspected. For real studies write your own materials. Generating a template has no effect on the journal.

```sh
python3 -m apps.cli fixture-template literature > "$OAL_DATA_DIR/literature.json"
python3 -m apps.cli submit "$project" --revision 1 --actor operator --request-id ledger-1 \
  --input "$OAL_DATA_DIR/literature.json"
python3 -m apps.cli show "$project"
```

After checking the stored citation, location, version and limitations, record your decision. The rationale below is for an investigator who has actually inspected the bundled source file.

```sh
python3 -m apps.cli decide "$project" accepted --revision 2 --actor operator --request-id g1-1 \
  --reason "I checked the ten synthetic rows against examples/demo.csv."
```

Continue using the revision returned by each successful write. Each submission requests review, and each `decide accepted` advances exactly one gate. The other decisions are `paused`, `rejected` and `changes_requested`. This walkthrough does not automate any approvals.

| Active stage | Operator action | Content to inspect before advancing |
| --- | --- | --- |
| literature | Submit the source ledger and decide G1 | Citation, precise location, source version and limitations |
| hypothesis | Submit a frozen protocol and decide G2 | Hypothesis, falsifier, alternative, fixed MAE method, baseline and study type |
| data | Submit a dataset manifest and decide G3 | Exact fixture digest, source and rights, units, partition and quality limitations |
| analysis | Run `fixture`, inspect its run record, then decide G4 | Ten rows, prediction MAE 0.7, baseline MAE 1.7, dataset/method hashes and runtime. Failure remains in the journal and blocks G4 |
| validation | Submit a validation report and decide G5 | Limits of the comparison and of independence. G5 can record `--outcome inconclusive` or `null` |
| manuscript | Submit a draft and decide G6 | Claim, linked accepted basis, limitations and AI disclosure |
| review | Submit a review record and decide G7 | Reviewer independence, conflicts, findings and residual limitations |

Use `fixture-template STAGE` to inspect the required JSON fields for each document. At analysis, use `fixture "$project" --revision N --actor operator --request-id run-1` in place of submitting a document. Inspect the result with `show` or in the dashboard.

A separate `suggest "$project" ROLE --revision N --actor operator --request-id ID` requests a bounded local mock suggestion. The methodologist works at hypothesis, data_curator at data, writer at manuscript and reviewer at review. It creates an activity record and increments the revision. The stage and its approval remain as before.

An operator already running a trusted single-model llama.cpp server on 127.0.0.1:8080 can supply `--local-model ALIAS` on a suggestion. Use its configured alias for the invocation. The adapter sends public role instructions and, for a matching catalogue project, selected fields from that bundled public brief. The operator's private drafts, source notes and observations stay in the lab. Inspect the returned invocation status, the exact request record and the recorded usage. Check the [role contract](AGENT_ROLES.md) for model setup, request limits and interrupted runs.

## Local export and revision

After G7, inspect the active documents and check rights and privacy. Then run `approve-export "$project" --revision N --actor operator --request-id release-1 --reason "..." --rights-checked`. Use the returned revision with `export "$project" --revision N`. The command atomically creates a content-addressed JSON file under the private lab's `exports/` and reports its digest. Synthetic studies export as `synthetic_software_walkthrough` (`empirical_outcome: not_evaluated`), and reviewed non-synthetic studies export as `empirical_local_bundle` carrying derived evidence level, G5 outcome, claims, reproductions, reserved evaluations and mandatory limitations (`local_export_only`, not published or externally reviewed).

For a local reproducibility check, run `python3 -m apps.cli verify-export --input FILE` on the same or another supported installation. It verifies all record digests, gate chains and approval bindings, reruns the bundled fixture for synthetic walkthroughs, and re-derives evidence levels/outcomes structurally for empirical bundles without re-running empirical data. See the [publication contract](PUBLICATION.md) for what this verifies.

To correct a study use `revise "$project" STAGE --reason "..." --revision N --actor operator --request-id ID`. A changed question requires reopening literature and supplying `--question`. Revisions preserve the previous record, invalidate dependent approvals and require a fresh export authorization. An earlier exported file remains a historical copy.

To build the independent public site run `python3 -m apps.portal /tmp/oal-public-site` with a new destination. Open its index.html. The build reads the distributed public catalogue. It has no lab upload step.
