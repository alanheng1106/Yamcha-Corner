"""FastAPI dependencies wiring routes to repositories.

Production: SQL repositories over a pooled connection (app.db).
Tests: app.dependency_overrides swaps these for fixture-backed repos so
endpoints run with no database.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends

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


def get_sales_repo(
    conn: Annotated[object, Depends(get_conn)],
) -> SalesRepository:
    return SQLSalesRepository(conn)  # type: ignore[arg-type]


def get_stockout_repo(
    conn: Annotated[object, Depends(get_conn)],
) -> StockoutRepository:
    return SQLStockoutRepository(conn)  # type: ignore[arg-type]


def get_expenses_repo(
    conn: Annotated[object, Depends(get_conn)],
) -> ExpensesRepository:
    return SQLExpensesRepository(conn)  # type: ignore[arg-type]


def get_cache_repo(
    conn: Annotated[object, Depends(get_conn)],
) -> CacheRepository:
    return SQLCacheRepository(conn)  # type: ignore[arg-type]
