import asyncio
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from app.poc import repository

RANK = {"market_code": "DE", "fiscal_year": 2024, "sort_by": "revenue_ratio", "top_k": 3}


@pytest.fixture
def databases():
    with TemporaryDirectory(prefix="finscope-poc-test-") as root:
        yield Path(root) / "poc.db", Path(root) / "finance.db"


def post(databases, endpoint, payload):
    async def send():
        mock, formal = databases
        async with AsyncClient(transport=ASGITransport(app=create_app(formal, mock)), base_url="http://test") as client:
            return await client.post(f"/internal/poc/{endpoint}", json=payload)
    return asyncio.run(send())


def test_rank_ratios_amounts_and_detail(databases):
    mock, formal = databases
    repository.initialize(mock)
    repository.initialize(mock)
    rank = post(databases, "rank-companies", RANK).json()
    assert rank["data_mode"] == "mock"
    assert [row["company_id"] for row in rank["data"]] == ["MOCK-001", "MOCK-003", "MOCK-002"]
    assert [row["revenue_ratio"] for row in rank["data"]] == ["25.00", "20.00", "15.00"]
    details = post(databases, "company-details", {"company_id": "MOCK-001", "market_code": "DE", "fiscal_year": 2024}).json()
    assert details["data"] == rank["data"][:1]
    assert details["evidence"] == rank["evidence"][:1]
    assert details["evidence"][0]["placeholder"] is True
    assert not formal.exists()
    amounts = post(databases, "rank-companies", {**RANK, "sort_by": "revenue_amount"}).json()
    assert [row["regional_revenue"] for row in amounts["data"]] == [3_000_000, 2_000_000, 1_000_000]


def test_fixture_changes_winner_and_market_year_filters(databases):
    repository.initialize(databases[0], "alternate")
    assert post(databases, "rank-companies", RANK).json()["data"][0]["company_id"] == "MOCK-003"
    assert post(databases, "rank-companies", {**RANK, "market_code": "FR", "fiscal_year": 2023}).json()["data"][0]["company_id"] == "MOCK-002"
    empty = post(databases, "rank-companies", {**RANK, "market_code": "ZZ"})
    assert empty.status_code == 200 and empty.json()["status"] == "no_data"
    assert empty.json()["data"] == []


@pytest.mark.parametrize("invalid", [{"market_code": "DE' OR 1=1"}, {"fiscal_year": "2024"}, {"top_k": 11}, {"sort_by": "sql"}, {"extra": "query"}])
def test_invalid_parameters(databases, invalid):
    response = post(databases, "rank-companies", {**RANK, **invalid})
    assert response.status_code == 422
    assert response.json()["code"] == "INVALID_PARAMETERS"
    assert not databases[0].exists()


def test_database_failure_and_query_timeout(databases):
    missing = post(databases, "rank-companies", RANK)
    assert missing.status_code == 503 and missing.json()["code"] == "DATABASE_ERROR"
    repository.initialize(databases[0])
    with closing(sqlite3.connect(databases[0])) as db:
        db.execute("BEGIN EXCLUSIVE")
        response = post(databases, "rank-companies", RANK)
        assert response.status_code == 504 and response.json()["code"] == "QUERY_TIMEOUT"


def test_formal_database_cannot_be_seeded(databases, monkeypatch):
    monkeypatch.setattr(repository, "sqlite_path", lambda: databases[1])
    with pytest.raises(ValueError, match="separate"):
        repository.initialize(databases[1])
    assert not databases[1].exists()
