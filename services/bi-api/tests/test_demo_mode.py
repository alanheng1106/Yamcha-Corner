"""Demo mode: the whole API serves the deterministic simulated dataset
with no database and no dependency overrides — exactly what a local
`uvicorn` run with DEMO_MODE=true does.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import demo_data as fx


@pytest.fixture
def demo_client() -> TestClient:
    import app.dependencies as deps
    from app.config import get_settings

    # Fresh demo repos per test (module-level singletons reset).
    deps._demo_sales = None
    deps._demo_stockouts = None
    deps._demo_expenses = None
    deps._demo_cache = None

    get_settings.cache_clear()
    import os

    os.environ["DEMO_MODE"] = "true"
    try:
        from app.main import app

        with TestClient(app) as c:
            yield c
    finally:
        del os.environ["DEMO_MODE"]
        get_settings.cache_clear()
        app.dependency_overrides.clear()


RANGE = f"?date_from={fx.START_DATE}&date_to={fx.ANCHOR_DATE}"


def test_health_in_demo(demo_client: TestClient) -> None:
    assert demo_client.get("/health").json() == {"status": "ok"}


def test_forecast_returns_numbers_and_insights(demo_client: TestClient) -> None:
    resp = demo_client.get(f"/api/bi/forecast/products{RANGE}&days=7")
    assert resp.status_code == 200
    body = resp.json()
    data = body["data"]
    names = {p["product_name"] for p in data["products"]}
    assert names == {"Roti Canai", "Teh Tarik", "Maggi Goreng"}
    teh = next(p for p in data["products"] if p["product_name"] == "Teh Tarik")
    assert teh["trend"] == "growing"
    assert teh["simulated_history"] is True
    assert "simulated" in teh["insight"]
    for p in data["products"]:
        assert len(p["points"]) == 7
        assert p["points"][0]["quantity"] > 0


def test_summary_with_simulated_counts(demo_client: TestClient) -> None:
    resp = demo_client.get(f"/api/bi/sales/summary{RANGE}")
    assert resp.status_code == 200
    body = resp.json()
    assert body["meta"]["data_sources"]["simulated"] > 0
    assert body["data"]["today"]["revenue"] > 0
    assert body["data"]["today"]["date"] == str(fx.ANCHOR_DATE)


def test_peak_hours_in_demo(demo_client: TestClient) -> None:
    resp = demo_client.get(f"/api/bi/peak-hours{RANGE}")
    data = resp.json()["data"]
    assert data["branch_peak_hour"]["hour"] == 8


def test_profit_summary_in_demo(demo_client: TestClient) -> None:
    resp = demo_client.get(f"/api/bi/profit/summary{RANGE}")
    data = resp.json()["data"]
    assert data["totals"]["operating_expenses"] == 13700.00
    assert data["totals"]["net_profit"] != 0


def test_stockouts_and_notify_in_demo(demo_client: TestClient) -> None:
    resp = demo_client.get(f"/api/bi/stockouts{RANGE}")
    assert resp.json()["data"]["ranking"][0]["product_name"] == "Roti Canai"

    notify = demo_client.post("/api/bi/stockouts/notify?threshold=3&lookback_days=200")
    # lookback extended to 200 days so the fixture's simulated stockouts
    # (all within ~10 days of the anchor) are inside the window.
    assert notify.status_code == 200
    created = notify.json()["data"]["notifications_created"]
    assert len(created) == 1
    assert created[0]["product"] == "Roti Canai"


def test_posted_sale_persists_in_demo(demo_client: TestClient) -> None:
    resp = demo_client.post(
        "/api/bi/sales",
        json={
            "branch_id": str(fx.BRANCH_PJ),
            "items": [
                {"product_id": str(fx.TEH_ID), "quantity": 3},
                {"product_id": str(fx.ROTI_ID), "quantity": 2},
            ],
        },
    )
    assert resp.status_code == 200
    assert resp.json()["data"]["data_source"] == "real"

    # It shows up in the trend immediately (shared demo repo instance).
    trend = demo_client.get(f"/api/bi/sales/trend{RANGE}&include_simulated=false")
    series = trend.json()["data"]["series"]
    assert len(series) >= 1
    assert series[-1]["revenue"] > 0
