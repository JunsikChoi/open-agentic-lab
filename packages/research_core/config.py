"""Location of a single operator's private lab."""
import os
from pathlib import Path


def default_data_dir() -> Path:
    configured = os.environ.get("OAL_DATA_DIR")
    return Path(configured).expanduser() if configured else Path.home() / ".local/share/open-agentic-lab"
