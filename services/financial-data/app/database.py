import sqlite3
from contextlib import closing
from pathlib import Path


def check_database(path: Path) -> bool:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(path, timeout=1)) as connection:
            return connection.execute("SELECT 1;").fetchone() == (1,)
    except (OSError, sqlite3.Error, ValueError):
        return False
