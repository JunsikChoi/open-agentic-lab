# Local read API

Start the process in the checkout with Python 3.11 or later.

```sh
python3 -m apps.api --data-dir "$HOME/.local/share/open-agentic-lab" --port 8766
```

Open the printed loopback URL. Startup opens or initializes the private store. All HTTP routes are read-only. Local programs that can reach the service can read the lab. Keep the listener on the trusted investigator's machine. The server accepts an exact loopback Host with its actual port, checks any Origin and sends no CORS permission or query logs.

Use `GET /api/v1/health` for process liveness. The [dashboard specification](../../docs/DASHBOARD.md) lists the versioned metadata routes, accepted filters, cursor contract, current limits and planned interfaces. Operator mutations use `python3 -m apps.cli`.

```sh
python3 -m unittest -v tests.test_dashboard
```
