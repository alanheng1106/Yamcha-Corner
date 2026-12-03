"""BI API entrypoint: uvicorn app.main:app --host 0.0.0.0 --port 8000."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api_conventions import register_error_handlers
from app.config import get_settings
from app.routers import analytics, sales, stockouts

app = FastAPI(
    title="BI API",
    description="Analytics & forecasting backend for the F&B management system (Person 4).",
    version="0.1.0",
)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
register_error_handlers(app)


@app.get("/health", tags=["system"])
def health() -> dict[str, str]:
    """Liveness probe for the Cloudflare tunnel."""
    return {"status": "ok"}


app.include_router(sales.router)
app.include_router(analytics.router)
app.include_router(stockouts.router)
