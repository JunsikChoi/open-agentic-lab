"""Usage: python -m apps.portal NEW_OUTPUT_DIRECTORY [--results DIR]"""
import argparse
from pathlib import Path

from .build import build


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the offline public research catalogue")
    parser.add_argument("output", type=Path, help="New directory to create under an existing parent")
    parser.add_argument("--results", type=Path, default=None,
                        help="Optional directory of reviewed schema_version 1 public result manifests")
    args = parser.parse_args()
    try:
        build(args.output, results_dir=args.results)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Catalogue build failed: {error}\n")


if __name__ == "__main__":
    main()
