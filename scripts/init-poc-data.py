import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "financial-data"))

from app.poc.repository import initialize, mock_path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create FinScope's fictional PoC fixture.")
    parser.add_argument("--db", type=Path)
    parser.add_argument("--fixture", choices=["default", "alternate"], default="default")
    args = parser.parse_args()
    initialize(args.db if args.db is not None else mock_path(), args.fixture)
    print(f"Initialized {args.fixture} fictional fixture.")
