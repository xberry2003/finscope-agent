import asyncio
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app


@pytest.fixture
def temp_database_directory():
    with TemporaryDirectory(prefix="finscope-test-") as directory:
        yield Path(directory)


async def get_health(database):
    async with AsyncClient(transport=ASGITransport(app=create_app(database)), base_url="http://test") as client:
        return await client.get("/health")


def test_health_creates_and_checks_isolated_sqlite(temp_database_directory):
    database = temp_database_directory / "nested" / "test.db"
    response = asyncio.run(get_health(database))
    assert response.status_code == 200
    assert response.json() == {"service": "financial-data", "status": "ok", "sqlite": "ok"}
    assert database.is_file()
    with closing(sqlite3.connect(database)) as connection:
        assert connection.execute("SELECT 1;").fetchone() == (1,)
        assert connection.execute("SELECT name FROM sqlite_master").fetchall() == []


def test_health_reports_database_connection_failure(temp_database_directory):
    database = temp_database_directory / "directory.db"
    database.mkdir()
    response = asyncio.run(get_health(database))
    assert response.status_code == 503
    assert response.json() == {"service": "financial-data", "status": "degraded", "sqlite": "error"}
    assert str(database) not in response.text
