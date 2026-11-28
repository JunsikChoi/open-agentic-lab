# Security and responsible research

## Supported environment

Open Agentic Lab is currently a **design scaffold**, not a running application. Its proposed first runtime is a single-investigator local application. Implement and use it on a trusted host, bound to `127.0.0.1`; do not expose its HTTP port to the internet, other devices, reverse proxies, or shared hosting without first designing and verifying authentication and isolation. Anyone able to access the local service or database should be treated as having access to the lab's records and actions.

Keep the workspace and backups private according to the data you use. Store secrets in local environment configuration, never in source or artifacts. Review source changes before running them and keep Python updated. Do not paste API keys or sensitive documents into opportunity or dataset metadata fields. Enable external model suggestions or bibliographic queries only if the corresponding network and privacy implications are acceptable.

## Responsible scope

The intended scope is benign, non-sensitive empirical science. Enforce these requirements in the initial MVP:

- Research opportunities are curated rather than arbitrary automated topics.
- Data analysis is restricted to a documented numeric comparison; arbitrary code execution and agent-controlled tools are not supported.
- Optional bibliographic searches and model suggestions have narrowly bounded purposes. Model outputs are untrusted, not authoritative instructions, verification, or executable code.
- Human approval gates local draft export. No external publishing, automatic submissions, or credentials management occurs.
- A source URL, recorded hash, result artifact or approval note is not proof that the data is authentic, the experiment is independent or the conclusions are correct.

Do not use the project for cyber intrusion, vulnerability exploitation, weapons development, harmful biological research, personal surveillance or other unsafe applications. Avoid sensitive personal or proprietary records. Comply with dataset access terms, relevant laws, ethical review and institutional requirements. A project may be unsafe or invalid even when its data is publicly accessible.

## Reporting a concern

Report security concerns privately to the repository maintainers through its configured private reporting mechanism, if available. If private security reporting is not configured, request a private channel without describing sensitive details in a public issue. Include the affected version, impact and a description sufficient for maintainers to assess the concern safely. Do not disclose credentials, private research information or exploit instructions publicly. Coordinate remediation and any public disclosure with maintainers.

For research integrity concerns, identify the affected artifact or documentation and the responsible evidence, not personal allegations. Do not treat a model-generated conclusion as evidence of misconduct.
