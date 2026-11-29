# Local research assistance

`packages.providers.suggest` runs an operator-selected role through the deterministic mock or an explicitly selected local llama.cpp model. The role receives one current, accepted artifact reference. Its reply and accounting are journaled together as a `provider_run`. The operator can inspect the reply in the project record. Templates test routing, lineage, revision conflicts and request replay offline.

`adapters.py` defines the provider protocol, typed request, route table and deterministic adapter. The default uses the built-in mock. For a single invocation, `--local-model ALIAS` targets the operator's direct loopback llama-server. `local.py` limits the wire payload to framework instructions and pinned public catalogue fields. See [the role and budget contract](../../docs/AGENT_ROLES.md) for available roles, limits and retry rules.

Run `python -m unittest tests.test_providers tests.test_local_provider` from the repository root.
