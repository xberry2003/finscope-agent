from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Response
from pydantic import BaseModel

from .config import sqlite_path
from .database import check_database


class Health(BaseModel):
    service: Literal["financial-data"] = "financial-data"
    status: Literal["ok", "degraded"]
    sqlite: Literal["ok", "error"]


def create_app(database_path: Path | None = None) -> FastAPI:
    app = FastAPI(title="FinScope Financial Data Service")
    database = database_path if database_path is not None else sqlite_path()

    @app.get("/health", responses={503: {"model": Health}})
    def health(response: Response) -> Health:
        response.headers["Cache-Control"] = "no-store"
        if check_database(database):
            return Health(status="ok", sqlite="ok")
        response.status_code = 503
        return Health(status="degraded", sqlite="error")

    return app


app = create_app()
