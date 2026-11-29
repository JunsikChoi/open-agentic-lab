# 0001. Offline research workflow and trust boundaries

Accepted for the first single-investigator release, 2026-11-28.

| Design issue | Decision and consequence |
| --- | --- |
| FastAPI, React, Postgres and workers were proposed before the first record could be reproduced | Use Python 3.11+, the standard library, transactionally migrated SQLite, a CLI for operator writes and a read-only loopback web application. The same core serves both interfaces. Browser output is rendered HTML with no frontend build requirement. Shared hosting, authenticated HTTP writes and additional storage adapters require separate decisions. |
| A dashboard shell precedes persistence in the handoff | Bootstrap and health come first. Introduce project views after persistence, gates and a fixed test computation have passed. |
| Project schema includes a broader domain than the operator guide | The local domain registry enables observational_astronomy, hydrology, climate_science, environmental_monitoring and energy_data. The original proposal is a design example, not an import endpoint. Scope expansion requires review. |
| Workflow stage, evidence level, result and public status could be conflated | Stage means next activity. Human decisions reference the exact input revision. No stage implies an empirical finding. Local outcomes include null, contradictory and inconclusive. Synthetic data remain illustrative at every stage. Independent reviews and actual publication have distinct external provenance requirements. |
| Review and export share a “ready” label | A completed review and explicit authority to export are distinct. Local export needs a specific human decision, a frozen manuscript digest and current revision. Public release and portal moderation are separate human decisions. |
| Dashboard and discovery use different rubrics | Use the five fields of the reviewed seed file: data_access, validation, research_gap, scope and resource_fit, each 0–5 with total 4 × sum. Keep source check, rights and novelty uncertainty visible independently of rank. |
| Retrying requests and revising an earlier stage can lose history | Serialize one command per SQLite write transaction; compare expected revision, save immutable artifacts and audit information together, and replay a request ID only for identical input. Returning to an earlier stage invalidates subsequent approvals. |
| Private and publishable data share a proposed DTO | The local store belongs outside the source checkout. Start the portal with a static build from bundled public seed metadata, with an empty results section. Operators cannot publish from the lab runtime. |
| Autonomous tools could consume secrets or contaminate evidence | No generated commands, external integrations or persistent agent tools. The only first calculation is a reviewed, bounded test fixture. Role suggestions stay distinct from observations. Enable real analyses or paid model routing only after isolation, human approval and budget accounting have independent tests. |

Keep the Python service interfaces behind adapters. SQLite remains a local storage choice. Artifact size limits and a single-user deployment bound this slice. Reconsider external immutable blob storage, PostgreSQL and workers when empirical datasets or concurrent independent operators require them.
