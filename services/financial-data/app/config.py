import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[3]
load_dotenv(PROJECT_ROOT / ".env")


def sqlite_path() -> Path:
    return PROJECT_ROOT / os.getenv("SQLITE_DB_PATH", "data/database/finance.db")
