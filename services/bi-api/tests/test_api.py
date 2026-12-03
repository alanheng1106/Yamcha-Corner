"""Stage 4 API tests: TestClient + fixture-backed repositories.

No database: app.dependency_overrides swaps the repository providers for
in-memory fixture repos, exactly as the design requires.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.dependencies import (
    get_expenses_repo,
    get_sales_repo,
    get_stockout_repo,
)
from app.main import app
from tests.fixtures import fixture_data as fx
from tests.repositories_fixture import (
    FixtureExpensesRepository,
    FixtureSalesRepository,
    FixtureStockoutRepository,
)


@pytest.fixture
def sales_repo() -> FixtureSalesRepository:
    return FixtureSalesRepository()


@pytest.fixture
def stockout_repo() -> FixtureStockoutRepository:
    return FixtureStockoutRepository(clock=fx.myt_to_utc(fx.ANCHOR_DATE, 23))


@pytest.fixture
def expenses_repo() -> FixtureExpensesRepository:
    return FixtureExpensesRepository()


@pytest.fixture
def client(
    sales_repo: FixtureSalesRepository,
    stockout_repo: FixtureStockoutRepository,
    expenses_repo: FixtureExpensesRepository,
) -> TestClient:
    app.dependency_overrides[get_sales_repo] = lambda: sales_repo
    app.dependency_overrides[get_stockout_repo] = lambda: stockout_repo
    app.dependency_overrides[get_expenses_repo] = lambda: expenses_repo
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


RANGE = f"?date_from={fx.START_DATE}&date_to={fx.ANCHOR_DATE}"


def test_health_still_ok(client: TestClient) -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_sales_summary_envelope(client: TestClient) -> None:
    resp = client.get(f"/api/bi/sales/summary{RANGE}")
    assert resp.status_code == 200
    body = resp.json()
    assert set(body.keys()) == {"data", "meta"}
    meta = body["meta"]
    assert meta["data_sources"]["real"] == 1
    assert meta["data_sources"]["simulated"] > 0
    data = body["data"]
    assert data["today"]["date"] == str(fx.ANCHOR_DATE)
    assert data["today"]["revenue"] > 0
    assert data["yesterday"]["revenue"] > 0
    assert any(p["name"] == "Teh Tarik" for p in data["top_products"])


def test_sales_summary_yesterday_comparison(client: TestClient) -> None:
    resp = client.get(f"/api/bi/sales/summary{RANGE}")
    data = resp.json()["data"]
    # Today vs yesterday both exist with revenue; change pct is a number.
    assert isinstance(data["revenue_change_pct"], float)


def test_sales_trend_daily_series(client: TestClient) -> None:
    resp = client.get(f"/api/bi/sales/trend{RANGE}")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["days"] == fx.DAYS
    days = [s["day"] for s in data["series"]]
    assert days[0] == str(fx.START_DATE)
    assert days[-1] == str(fx.ANCHOR_DATE)
    total_qty = sum(s["quantity"] for s in data["series"])
    assert total_qty > 0


def test_post_sale_records_real_row(
    client: TestClient, sales_repo: FixtureSalesRepository
) -> None:
    from app.schemas.common import BIQueryParams

    resp = client.post(
        "/api/bi/sales",
        json={
            "branch_id": str(fx.BRANCH_PJ),
            "items": [{"product_id": str(fx.ROTI_ID), "quantity": 5}],
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["data"]["data_source"] == "real"
    assert body["meta"]["data_sources"]["real"] == 1
    # The new row is stamped with today's date (endpoint uses real now).
    rows = sales_repo.get_daily_product_sales(
        BIQueryParams(
            date_from=date.today(), date_to=date.today(), include_simulated=False
        )
    )
    roti_real = [r for r in rows if r["product_id"] == fx.ROTI_ID]
    assert any(r["quantity"] == 5 for r in roti_real)


def test_post_sale_rejects_invalid_payload(client: TestClient) -> None:
    resp = client.post("/api/bi/sales", json={"branch_id": "not-a-uuid", "items": []})
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "VALIDATION_ERROR"


def test_post_sale_rejects_nonpositive_quantity(client: TestClient) -> None:
    resp = client.post(
        "/api/bi/sales",
        json={
            "branch_id": str(fx.BRANCH_PJ),
            "items": [{"product_id": str(fx.ROTI_ID), "quantity": 0}],
        },
    )
    assert resp.status_code == 422


def test_forecast_products_endpoint(client: TestClient) -> None:
    resp = client.get(f"/api/bi/forecast/products{RANGE}&days=7")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["horizon_days"] == 7
    names = {p["product_name"] for p in data["products"]}
    assert names == {"Roti Canai", "Teh Tarik", "Maggi Goreng"}
    for p in data["products"]:
        assert len(p["points"]) == 7
        assert p["insight"]


def test_peak_hours_endpoint(client: TestClient) -> None:
    resp = client.get(f"/api/bi/peak-hours{RANGE}")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["branch_peak_hour"]["hour"] == 8
    assert len(data["products"]) == 3


def test_stockouts_list_and_ranking(client: TestClient) -> None:
    resp = client.get(f"/api/bi/stockouts{RANGE}")
    assert resp.status_code == 200
    body = resp.json()
    assert body["data"]["ranking"][0]["product_name"] == "Roti Canai"
    assert body["data"]["ranking"][0]["stockout_count"] == 4
    assert body["meta"]["data_sources"]["simulated"] == 5


def test_stockout_report_creates_real_event(
    client: TestClient, stockout_repo: FixtureStockoutRepository
) -> None:
    resp = client.post(
        "/api/bi/stockouts/report",
        json={
            "branch_id": str(fx.BRANCH_PJ),
            "product_id": str(fx.TEH_ID),
            "duration_minutes": 30,
            "estimated_lost_sales": 20.0,
        },
    )
    assert resp.status_code == 200
    assert resp.json()["data"]["data_source"] == "real"
    # Visible in the listing with the real-only filter (stamped with today).
    from app.schemas.common import BIQueryParams

    rows = stockout_repo.get_stockouts(
        BIQueryParams(
            date_from=date.today() - timedelta(days=1),
            date_to=date.today() + timedelta(days=1),
            include_simulated=False,
        )
    )
    assert len(rows) == 1
    assert rows[0]["product_id"] == fx.TEH_ID


def test_stockout_notify_creates_notification(
    client: TestClient, stockout_repo: FixtureStockoutRepository
) -> None:
    resp = client.post("/api/bi/stockouts/notify?threshold=3&lookback_days=14")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert len(data["notifications_created"]) == 1
    assert data["notifications_created"][0]["product"] == "Roti Canai"
    assert len(stockout_repo.notifications) == 1


def test_profit_summary_endpoint(client: TestClient) -> None:
    resp = client.get(f"/api/bi/profit/summary{RANGE}")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["totals"]["operating_expenses"] == 13700.00
    assert data["totals"]["net_profit"] == round(
        data["totals"]["gross_profit"] - 13700.00, 2
    )


def test_profit_forecast_endpoint(client: TestClient) -> None:
    resp = client.get(f"/api/bi/profit/forecast{RANGE}")
    assert resp.status_code == 200
    data = resp.json()["data"]["prediction"]
    assert data["predicted_revenue"] > 0
    assert data["assumptions"]


def test_include_simulated_false(client: TestClient) -> None:
    resp = client.get(f"/api/bi/sales/summary{RANGE}&include_simulated=false")
    body = resp.json()
    assert body["meta"]["data_sources"]["simulated"] == 0
    assert body["meta"]["data_sources"]["real"] == 1
    # Today's summary now counts only the single real roti block.
    assert body["data"]["today"]["transactions"] == 1


def test_unknown_route_error_envelope(client: TestClient) -> None:
    resp = client.get("/api/bi/nope")
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "NOT_FOUND"
