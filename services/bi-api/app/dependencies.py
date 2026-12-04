"""FastAPI dependencies wiring routes to repositories.

Production: SQL repositories over a pooled connection (app.db).
Demo mode (DEMO_MODE=true): in-memory repositories over the deterministic
simulated dataset from app.demo_data — no database needed. All demo rows
are data_source='simulated' so the UI keeps its "Simulated data" badge.
Tests: app.dependency_overrides swaps these providers for fresh fixture
repos, same mechanism, so endpoints run with no database.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends

from app.config import get_settings
from app.db import get_conn
from app.repositories.interfaces import (
    CacheRepository,
    ExpensesRepository,
    SalesRepository,
    StockoutRepository,
)
from app.repositories.sql_repos import SQLSalesRepository
from app.repositories.sql_repos_extra import (
    SQLCacheRepository,
    SQLExpensesRepository,
    SQLStockoutRepository,
)

# Demo mode keeps one shared repo instance per type so POSTed real rows
# persist across requests for the lifetime of the server process.
_demo_sales: SalesRepository | None = None
_demo_stockouts: StockoutRepository | None = None
_demo_expenses: ExpensesRepository | None = None
_demo_cache: CacheRepository | None = None


def get_demo_sales_repo() -> SalesRepository:
    """The shared demo-mode sales repo, independent of FastAPI DI.
    Used by code that manages its own short-lived SQL connection and
    needs the demo fallback outside the dependency system."""
    global _demo_sales
    if _demo_sales is None:
        from app.demo_repositories import DemoSalesRepository

        _demo_sales = DemoSalesRepository()
    return _demo_sales


def get_sales_repo(
    conn: Annotated[object, Depends(get_conn)],
) -> SalesRepository:
    settings = get_settings()
    if settings.demo_mode:
        global _demo_sales
        if _demo_sales is None:
            from app.demo_repositories import DemoSalesRepository

            _demo_sales = DemoSalesRepository()
        return _demo_sales
    return SQLSalesRepository(conn)  # type: ignore[arg-type]


def get_stockout_repo(
    conn: Annotated[object, Depends(get_conn)],
) -> StockoutRepository:
    settings = get_settings()
    if settings.demo_mode:
        global _demo_stockouts
        if _demo_stockouts is None:
            from app.demo_repositories import DemoStockoutRepository

            _demo_stockouts = DemoStockoutRepository()
        return _demo_stockouts
    return SQLStockoutRepository(conn)  # type: ignore[arg-type]


def get_expenses_repo(
    conn: Annotated[object, Depends(get_conn)],
) -> ExpensesRepository:
    settings = get_settings()
    if settings.demo_mode:
        global _demo_expenses
        if _demo_expenses is None:
            from app.demo_repositories import DemoExpensesRepository

            _demo_expenses = DemoExpensesRepository()
        return _demo_expenses
    return SQLExpensesRepository(conn)  # type: ignore[arg-type]


def get_cache_repo(
    conn: Annotated[object, Depends(get_conn)],
) -> CacheRepository:
    settings = get_settings()
    if settings.demo_mode:
        global _demo_cache
        if _demo_cache is None:
            from app.demo_repositories import DemoCacheRepository

            _demo_cache = DemoCacheRepository()
        return _demo_cache
    return SQLCacheRepository(conn)  # type: ignore[arg-type]
