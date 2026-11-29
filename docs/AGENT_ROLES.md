# Agent roles and execution model

An agent is a bounded research-assistance role, not an independent scientist. Its permissions are determined by the application and operator, never by its prompt or its own output. Begin with mock agents and manually initiated tasks; add a model provider only after the evidence system is tested.

## Implemented local roles

The CLI and dashboard run one bounded role per explicit request. Each operation resolves the active human-accepted artifact from the preceding gate and records its ID, revision and digest. The default mock uses a fixed template. For a specific role invocation an operator can choose a model alias on their own llama.cpp server (`--local-model`), or the configured OpenAI-compatible endpoint (`--provider openai_compat`; see below).

| Role ID | Active stage | Accepted input stage | Mock model ID |
| --- | --- | --- | --- |
| `methodologist` | hypothesis | literature | `mock-design` |
| `data_curator` | data | hypothesis | `mock-design` |
| `writer` | manuscript | validation | `mock-editor` |
| `reviewer` | review | manuscript | `mock-critic` |

A `provider_run` contains the operator, stage and role, expected project revision, exact input reference, instruction and its hash, provider/model/version, timestamps, duration, structured output or error code, and retry parent. Every output is tagged `model_suggestion`. Accepting a gate still requires the appropriate workflow artifact and human decision. The mock's direct provider fee is zero USD. Token counts are unknown and stored as null. The mock exercises application behavior using fixed text.

One call uses one input and accepts a JSON object containing a single nonempty `suggestion` string of at most 1,024 characters. All adapters share one per-role and one per-project budget over the project's lifetime. The operator sets them in provider settings: `max_role_calls` defaults to 4 (allowed range 1–50) and `max_project_calls` defaults to 12 (allowed range 1–100). The ranges are hard safety bounds. Failures count toward both limits. Replaying the exact request returns the original snapshot without consuming another call. When the latest attempt for the same input and role failed, an explicit retry must name its record ID. Unknown fields and adapter failures produce a failed run with a safe error code. Inspect each outcome in the project records.

### Optional inference on a local llama.cpp server

Use an operator-owned, single-model `llama-server` with local GGUF weights, a chat template supported by the model, a stable alias, and sufficient local compute. For example, after installing the server and obtaining a licensed model independently, run the command below with its real file path. The chosen alias identifies this loaded model; the operator should record the file checksum and server build for their setup. The lab does not verify the server's binaries or weights.

```sh
llama-server -m /path/to/local-model.gguf --alias lab-model --host 127.0.0.1 --port 8080
```

From a project at the hypothesis stage with accepted literature, run one model request:

```sh
python -m apps.cli suggest "$PROJECT_ID" methodologist --local-model lab-model \
  --actor investigator --revision "$REVISION" --request-id method-review-01
```

The `llama.cpp` route calls only the direct `127.0.0.1:8080/v1/chat/completions` endpoint. Use a trusted local process on that port. A local router, reverse proxy or forwarded service can send prompts elsewhere and is outside the supported setup. The client makes one POST and follows no redirects. Its request has no credentials, tools, model-loading operation or configurable URL. The server generation limit is 192 tokens; the client allows 30 seconds to connect, 30 seconds once connected and 24 KiB for the reply. A disconnected or timed-out server may still consume local compute.

For a project accepted from the catalogue the adapter reconstructs four fields from the installed, pinned public brief: question, source identifier, validation proposal and uncertainty, each up to 1,000 characters. For a private question the role receives only the generic instruction. The model cannot inspect personal research, accepted protocol text, private revisions, reviewer names, holdouts or artifact identifiers. Exact outbound messages, generation options and their digest are retained in the local reservation. Advice concerns the public brief or generic methodology. The received chat alias must match the requested alias. Tool calls, malformed responses and incomplete generations produce a failure record.

A committed reservation consumes one call before inference and frees the database lock while the server works. An identical request can inspect the same reservation or result without dispatching again. A local completion appends one operational receipt to the observed revision without advancing the scientific record. A concurrent project change discards the returned content and marks the receipt stale. After a process interruption, the reservation remains charged with an unknown outcome. An explicit retry for the same role/input needs a fresh request ID and the failed/stale receipt ID, or an unresolved reservation ID after its 70-second lease. Retries consume budget again. The server's reported token counts and optional system fingerprint are retained when available. Unreported usage, local model version and actual/estimated dollar cost are unknown. No billing estimate is inferred from tokens.

### Configurable OpenAI-compatible provider

`packages/providers/openai_compat.py` serves an operator-run OpenAI-compatible server or, with explicit opt-in, a hosted one. Configure it with `GET`/`POST /api/v1/settings/provider` or `python -m apps.cli provider-settings --set KEY=VALUE --actor ... --request-id ...`:

| Setting | Values |
| --- | --- |
| `endpoint_url` | Loopback HTTP on an explicit port, for example `http://127.0.0.1:8080` (llama-server), `http://localhost:11434` (Ollama), `http://127.0.0.1:8000` (vLLM) or `http://localhost:1234` (LM Studio). An optional `/v1` suffix is allowed. An `https://` host requires `allow_remote: true`. URLs with credentials, a query, a fragment or a non-loopback plain-HTTP host are refused. `localhost` is resolved to `127.0.0.1` numerically. |
| `default_model` | Model name used when a request names none (letters, digits and `. _ : / @ + -`; up to 128 characters, so `llama3.2:3b` and `Qwen/Qwen2.5-7B-Instruct` work). |
| `max_project_calls`, `max_role_calls` | Role-suggestion budgets, 12 and 4 by default. |
| `timeout_seconds` | 5–180, default 60, with a total deadline once connected. |
| `api_key_env` | Optional **name** of an environment variable such as `OAL_PROVIDER_API_KEY`. The key is read at call time and sent as a bearer token. It is never stored, logged or returned; settings show only `api_key_present`. |

Every save appends a revision to the private `lab_settings` table; `null` resets a field to its default. Role suggestions through this adapter use the same reservation, receipt, stale-revision, retry and budget rules as llama.cpp, and the same public-only payload. The reservation records the endpoint, whether it is remote and the key variable's name. Research-gap synthesis from cached arXiv papers ([discovery](DISCOVERY_ENGINE.md)) uses the same endpoint, model, key and timeout settings, with a 2,048-token limit and a 256 KiB reply cap. The reply model name is recorded. A mismatch is flagged for `openai_compat` but fails synthesis on the fixed `llama.cpp` route. The dashboard probe (`GET /api/v1/lab?check_llama=1`) sends one credential-free `GET /v1/models` to a loopback endpoint and lists loaded models. Remote endpoints are never probed. Decisions and data-flow boundaries are in [ADR 0005](decisions/0005-domains-discovery-providers.md).

### Offline evaluation harness

`python -m apps.cli eval-harness` or `POST /api/v1/evaluation/run` runs 12 deterministic checks in disposable labs, using scripted arXiv and model replies on the real code paths. It checks that injected paper instructions stay confined to untrusted reference text, that injected actions and tool calls fail closed, and that an injected approval cannot advance a gate. It checks that hallucinated or out-of-subset citations are rejected while real ones pass with snapshot URLs. It checks that accepted proposals grant no gate, that model suggestions cannot be cited as evidence and that synthesized origins cannot be forged. It also checks that malformed, oversized or extra-field replies fail closed. The result is `{passed, total, all_passed, checks: [{id, category, name, passed, detail}]}`. It evaluates application safeguards, not model quality.

Run `python -m unittest tests.test_providers tests.test_local_provider tests.test_eval_harness` for offline checks covering both adapters, response validation, interrupted and concurrent requests, quota accounting and private data exclusion. Tests provide a scripted transport and do not require a model download. Real model quality, hardware performance and independent validation remain operator evaluation tasks. The HTTP contract and alias settings follow the [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md).

## Proposed role catalog

| Role | Reviewed input | Output | Boundary / acceptance |
|---|---|---|---|
| Research coordinator | Approved brief, current stage, budget | Proposed next task and rationale | Human controls scope and progression |
| Literature assistant | Reviewed citations and allowed source excerpts | Source ledger, comparison of findings, uncertainty | Exact claims and citations checked by human; no unsupervised retrieval |
| Hypothesis assistant | Research question and verified literature | Falsifiable alternatives, initial methods and limitations | Human approves and freezes analysis plan |
| Data curator | Approved dataset record and metadata | Manifest, units, missingness/coverage checks | Deterministic checks; no arbitrary downloads or access to secrets |
| Analysis assistant | Frozen inputs, protocol and authorized method | Proposed interpretation of deterministic results | Only reviewed isolated routines produce numerical results |
| Statistician | Computed metrics, design, assumptions | Critique, uncertainty and bias checks | Human decides whether checks are adequate; no causal claims from correlation |
| Critical reviewer | Claims, evidence and known limitations | Counter-explanations, leakage concerns, missing evidence | Does not see restricted holdout during development; model disagreement is not independent evidence |
| Reproducibility assistant | Approved analysis manifest and identified inputs | Human-readable rerun steps and comparison report | Reproduction status requires independently executed, recorded checks |
| Writing assistant | Reviewed claims and reference IDs | Manuscript draft with limitations and disclosure | Unsupported claims remain flagged; no invented citations |
| Review assistant | Draft and claim-to-evidence links | Review findings and requested revisions | Human decides whether to accept or reject |

The principal investigator is the person operating the lab. Independent peer review is external to these roles.

## Planned job record

Each bounded role invocation has its own ID, project and revision, role, authorized input artifact IDs and digests, selected provider/model/version, requested output schema, timestamps, status, token usage if supplied, estimated and actual cost if available, errors, retry parent, output artifact ID and the responsible human decision. The payload stores only necessary reviewed context, not secrets or entire unrelated datasets. No role can escalate its own privileges, modify prior evidence, bypass a review, or submit to a third party.

## Routing and budgets

- Keep a provider-neutral interface. `mock` is the default; live providers are explicit opt-in.
- Allow operator-set project and task budgets, request/time limits, and cancellation. Reserve or check budget before a paid call and stop safely when a limit is reached. Unknown usage is displayed as unknown, not zero.
- Route cheap, constrained categorization tasks differently from difficult interpretation and critique only after measuring quality. Log the actual provider and model, not just a role name.
- A model failure is represented as a failed run with an error; preserve the old artifact and allow a reviewed retry. Outputs do not automatically authorize further actions.
- Treat all external content and model messages as untrusted text. Do not execute model-generated shell instructions or accept requested network, credential or tool access.

## Evaluation before enabling a role

Use a fixture of verified inputs, compare suggested claims to source passages and deterministic metrics, and score citation correctness, unsupported statements, omissions, uncertainty, and cost. Include adversarial instructions embedded in sources and missing-data examples. Require the application to reject schema violations and evidence promotion without an external or human record. Document unresolved error rates; higher model confidence is not evidence quality.

