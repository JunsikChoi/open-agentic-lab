# Local research assistance

`packages.providers.suggest` runs an operator-selected role through the deterministic mock or an explicitly selected local llama.cpp model. The role receives one current, accepted artifact reference. Its reply and accounting are journaled together as a `provider_run`. The operator can inspect the reply in the project record. Templates test routing, lineage, revision conflicts and request replay offline.

`adapters.py` defines the provider protocol, typed request, route table and deterministic adapter. The default uses the built-in mock. For a single invocation, `--local-model ALIAS` targets the operator's direct loopback llama-server. `local.py` limits the wire payload to framework instructions and pinned public catalogue fields. See [the role and budget contract](../../docs/AGENT_ROLES.md) for available roles, limits and retry rules.

`openai_compat.py` targets an operator-configured OpenAI-compatible endpoint: loopback on an explicit port, or HTTPS with an explicit remote opt-in. Any API key is read from a named environment variable at call time. `settings.py` validates and versions the endpoint, default model, timeout and call budgets in the private lab. See [ADR 0005](../../docs/decisions/0005-domains-discovery-providers.md).

Run `python -m unittest tests.test_providers tests.test_local_provider` from the repository root.
