"""Shared API conventions: envelope shape, error codes, data_source meta.

Every success response is:
    {"data": ..., "meta": {..., "data_sources": {"real": n, "simulated": n}}}
Every error response is:
    {"error": {"code": <stable string>, "message": <human text>}}
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

# Stable machine-readable error codes (assumption 12)
VALIDATION_ERROR = "VALIDATION_ERROR"
NOT_FOUND = "NOT_FOUND"
INSUFFICIENT_DATA = "INSUFFICIENT_DATA"
INTERNAL_ERROR = "INTERNAL_ERROR"


class DataSources(BaseModel):
    real: int = 0
    simulated: int = 0

    def add(self, source: str | None) -> None:
        key = "real" if source == "real" else "simulated"
        setattr(self, key, getattr(self, key) + 1)


class Meta(BaseModel):
    generated_at: datetime
    range_from: datetime | None = None
    range_to: datetime | None = None
    data_sources: DataSources = Field(default_factory=DataSources)

    @staticmethod
    def now(from_: Any = None, to: Any = None) -> Meta:
        return Meta(generated_at=datetime.now(UTC), range_from=from_, range_to=to)


def ok(data: Any, meta: Meta) -> dict[str, Any]:
    return {"data": data, "meta": meta.model_dump(mode="json")}


def error_response(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status, content={"error": {"code": code, "message": message}}
    )


def register_error_handlers(app: FastAPI) -> None:
    """Uniform JSON error shape for validation and unhandled errors."""

    @app.exception_handler(RequestValidationError)
    async def _validation(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return error_response(422, VALIDATION_ERROR, str(exc.errors()[:3]))

    @app.exception_handler(404)
    async def _not_found(request: Request, exc: Exception) -> JSONResponse:
        return error_response(404, NOT_FOUND, "Route not found")

    @app.exception_handler(Exception)
    async def _internal(request: Request, exc: Exception) -> JSONResponse:
        return error_response(500, INTERNAL_ERROR, f"Unexpected server error: {exc}")
