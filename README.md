# Open Agentic Lab

Open-source, evidence-first local research workspace for reproducible empirical science (Python 3.11+, Linux, offline stdlib core).

```bash
python3 -m apps.cli init
python3 -m apps.api  # http://127.0.0.1:8766/
```

Run `make check && make lint` to verify. Private lab data lives outside the repo (`OAL_DATA_DIR`, default `~/.local/share/open-agentic-lab`). Bundled fixtures under `examples/` are synthetic/curated test inputs reusable under [LICENSE](LICENSE).

See [AGENTS.md](AGENTS.md), [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [LICENSE](LICENSE).
