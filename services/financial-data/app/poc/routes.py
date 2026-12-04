from pathlib import Path

from fastapi import APIRouter, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute

from .repository import query
from .schemas import DetailInput, RankInput, Result


class PocRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request):
            try:
                return await handler(request)
            except RequestValidationError:
                return Response(Result(status="error", code="INVALID_PARAMETERS").model_dump_json(),
                                status_code=422, media_type="application/json")
            except Exception:
                return Response(Result(status="error", code="INTERNAL_ERROR").model_dump_json(),
                                status_code=500, media_type="application/json")
        return handle


def poc_router(path: Path) -> APIRouter:
    router = APIRouter(prefix="/internal/poc", route_class=PocRoute)

    def execute(request: RankInput | DetailInput, response: Response) -> Result:
        result = query(path, request)
        if result.status == "error":
            response.status_code = 504 if result.code == "QUERY_TIMEOUT" else 503
        return result

    @router.post("/rank-companies")
    def rank(request: RankInput, response: Response) -> Result:
        return execute(request, response)

    @router.post("/company-details")
    def details(request: DetailInput, response: Response) -> Result:
        return execute(request, response)

    return router
