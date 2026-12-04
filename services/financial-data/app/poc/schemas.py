from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

Market = Annotated[str, Field(pattern=r"^[A-Z]{2}$")]
Year = Annotated[int, Field(strict=True, ge=1900, le=2100)]
Company = Annotated[str, Field(pattern=r"^MOCK-\d{3}$")]


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    market_code: Market
    fiscal_year: Year


class RankInput(Selection):
    sort_by: Literal["revenue_ratio", "revenue_amount"]
    top_k: Annotated[int, Field(strict=True, ge=1, le=10)]


class DetailInput(Selection):
    company_id: Company


class Evidence(BaseModel):
    evidence_id: str
    source_document: str
    pdf_page: int
    placeholder: Literal[True] = True


class Revenue(DetailInput):
    company_name: str
    regional_revenue: int
    total_revenue: int
    revenue_ratio: str | None
    currency: Literal["CNY"]
    unit: Literal["元"]
    evidence_id: str


class Result(BaseModel):
    status: Literal["ok", "no_data", "error"]
    data_mode: Literal["mock"] = "mock"
    data: list[Revenue] = Field(default_factory=list)
    evidence: list[Evidence] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=lambda: ["当前为虚构测试数据，不代表真实上市公司信息"])
    code: str | None = None
