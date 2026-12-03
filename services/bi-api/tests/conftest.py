"""Shared pytest fixtures: fixture-backed repos, no database required."""

from __future__ import annotations

import pytest

from app.schemas.common import BIQueryParams
from tests.fixtures import fixture_data as fx
from tests.repositories_fixture import (
    FixtureCacheRepository,
    FixtureExpensesRepository,
    FixtureSalesRepository,
    FixtureStockoutRepository,
)


@pytest.fixture
def sales_repo() -> FixtureSalesRepository:
    return FixtureSalesRepository()


@pytest.fixture
def stockout_repo() -> FixtureStockoutRepository:
    return FixtureStockoutRepository()


@pytest.fixture
def expenses_repo() -> FixtureExpensesRepository:
    return FixtureExpensesRepository()


@pytest.fixture
def cache_repo() -> FixtureCacheRepository:
    return FixtureCacheRepository()


@pytest.fixture
def all_params() -> BIQueryParams:
    """Default query: whole fixture range, simulated included."""
    return BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)


@pytest.fixture
def real_only_params() -> BIQueryParams:
    """Real-data-only query (the 'real layered on top' view)."""
    return BIQueryParams(
        date_from=fx.START_DATE,
        date_to=fx.ANCHOR_DATE,
        include_simulated=False,
    )


@pytest.fixture
def day_params() -> BIQueryParams:
    """Single-day query: the anchor day."""
    return BIQueryParams(date_from=fx.ANCHOR_DATE, date_to=fx.ANCHOR_DATE)
