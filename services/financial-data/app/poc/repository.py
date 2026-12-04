import os
import sqlite3
from contextlib import closing
from decimal import Decimal, localcontext
from pathlib import Path
from time import monotonic

from ..config import PROJECT_ROOT, sqlite_path
from .schemas import DetailInput, Evidence, RankInput, Result, Revenue


def guard_mock_path(path: Path) -> Path:
    formal = sqlite_path().resolve()
    resolved = path.resolve()
    if resolved == formal or (resolved.exists() and formal.exists() and resolved.samefile(formal)):
        raise ValueError("Mock database must be separate from the finance database")
    return resolved


def mock_path() -> Path:
    return guard_mock_path(PROJECT_ROOT / os.getenv("POC_DB_PATH", "data/mock/poc.db"))


def initialize(path: Path, fixture: str = "default") -> None:
    if fixture not in ("default", "alternate"):
        raise ValueError("Unknown fixture")
    path = guard_mock_path(path)
    if fixture == "alternate" and path == (PROJECT_ROOT / "data/mock/poc.db").resolve():
        raise ValueError("Alternate fixture needs a separate --db")
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as db:
        db.execute("PRAGMA foreign_keys = ON")
        db.executescript("""
          CREATE TABLE IF NOT EXISTS mock_companies (
            company_id TEXT PRIMARY KEY, company_name TEXT NOT NULL, industry TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS mock_market_revenues (
            company_id TEXT NOT NULL REFERENCES mock_companies, market_code TEXT NOT NULL,
            fiscal_year INTEGER NOT NULL, regional_revenue INTEGER NOT NULL CHECK(regional_revenue >= 0),
            total_revenue INTEGER NOT NULL CHECK(total_revenue >= 0), currency TEXT NOT NULL,
            unit TEXT NOT NULL, evidence_id TEXT NOT NULL, source_document TEXT NOT NULL,
            pdf_page INTEGER NOT NULL, PRIMARY KEY(company_id, market_code, fiscal_year)
          );
          CREATE INDEX IF NOT EXISTS mock_market_year ON mock_market_revenues(market_code, fiscal_year);
        """)
        with db:
            db.executemany("INSERT OR REPLACE INTO mock_companies VALUES (?, ?, ?)", [
                (f"MOCK-00{i}", f"测试企业{letter}", "虚构制造业") for i, letter in enumerate("ABC", 1)
            ])
            samples = [(1, "DE", 2024, 2_000_000, 8_000_000),
                       (2, "DE", 2024, 3_000_000, 20_000_000),
                       (3, "DE", 2024, 1_000_000 if fixture == "default" else 2_000_000, 5_000_000),
                       (1, "DE", 2023, 800_000, 4_000_000),
                       (2, "FR", 2023, 700_000, 5_000_000)]
            db.executemany("INSERT OR REPLACE INTO mock_market_revenues VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [
                (f"MOCK-00{i}", market, year, regional, total, "CNY", "元",
                 f"MOCK-E-{i}-{market}-{year}", f"虚构证据占位 {year}", 10 + i)
                for i, market, year, regional, total in samples
            ])


SELECT = """
SELECT c.company_name, r.* FROM mock_market_revenues r
JOIN mock_companies c ON c.company_id = r.company_id
WHERE r.market_code = ? AND r.fiscal_year = ?
"""


def query(path: Path, request: RankInput | DetailInput) -> Result:
    deadline = monotonic() + 0.35
    try:
        with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True, timeout=0.25)) as db:
            db.row_factory = sqlite3.Row
            db.set_progress_handler(lambda: int(monotonic() >= deadline), 250)
            params = (request.market_code, request.fiscal_year)
            if isinstance(request, DetailInput):
                rows = db.execute(SELECT + " AND r.company_id = ?", (*params, request.company_id)).fetchall()
            else:
                rows = db.execute(SELECT + " ORDER BY r.company_id LIMIT 1001", params).fetchall()
                if len(rows) > 1000:
                    return Result(status="error", code="QUERY_LIMIT")
    except sqlite3.Error as exc:
        if getattr(exc, "sqlite_errorcode", None) in (sqlite3.SQLITE_INTERRUPT, sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
            return Result(status="error", code="QUERY_TIMEOUT")
        return Result(status="error", code="DATABASE_ERROR")

    def ratio(row):
        return Decimal(row["regional_revenue"]) / row["total_revenue"] if row["total_revenue"] else None

    with localcontext() as ctx:
        ctx.prec = 50  # Orders ratios before rounding, including large SQLite integer inputs.
        if isinstance(request, RankInput):
            if request.sort_by == "revenue_amount":
                rows.sort(key=lambda row: -row["regional_revenue"])
            else:
                rows.sort(key=lambda row: -(ratio(row) if row["total_revenue"] else Decimal("-1")))
            rows = rows[:request.top_k]
        data = []
        evidence = []
        for row in rows:
            value = ratio(row)
            data.append(Revenue(
                **{name: row[name] for name in Revenue.model_fields if name != "revenue_ratio"},
                revenue_ratio=None if value is None else format((value * 100).quantize(Decimal("0.01")), "f"),
            ))
            evidence.append(Evidence(**{name: row[name] for name in ("evidence_id", "source_document", "pdf_page")}))
    return Result(status="ok" if data else "no_data", data=data, evidence=evidence)
