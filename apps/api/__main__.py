import argparse
from pathlib import Path

from apps.api.server import serve
from packages.research_core.config import default_data_dir
from packages.research_core.store import LabError, Store


def main():
    parser = argparse.ArgumentParser(description="Open the private, read-only lab dashboard on loopback.")
    parser.add_argument("--data-dir", type=Path, default=default_data_dir())
    parser.add_argument("--port", type=int, default=8766, help="loopback port (default: %(default)s)")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("port must be 0–65535")
    try:
        serve(Store(args.data_dir), args.port)
    except KeyboardInterrupt:
        pass
    except (OSError, LabError) as exc:
        parser.exit(1, f"Could not start the local dashboard: {exc}\n")


if __name__ == "__main__":
    main()
