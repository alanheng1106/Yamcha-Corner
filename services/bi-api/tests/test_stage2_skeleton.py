"""Stage 2 smoke tests: fixtures and repositories behave as the SQL layer
would, and the app imports with /health up."""

from __future__ import annotations

from decimal import Decimal

from app.schemas.common import BIQueryParams
from tests.fixtures import fixture_data as fx
from tests.repositories_fixture import FixtureSalesRepository


def test_fixture_dataset_is_deterministic() -> None:
    t1 = fx.build_transactions()
    t2 = fx.build_transactions()
    assert t1 == t2
    assert len(t1) == fx.DAYS * 3 * 3  # 30 days x 3 products x 3 blocks


def test_fixture_has_real_layer() -> None:
    real = [t for t in fx.TRANSACTIONS if t["data_source"] == "real"]
    assert len(real) == 1
    assert real[0]["transaction_time"] == fx.myt_to_utc(fx.ANCHOR_DATE, 20)
    assert real[0]["items"][0]["product_id"] == fx.ROTI_ID


def test_daily_sales_buckets_by_myt_day() -> None:
    repo = FixtureSalesRepository()
    rows = repo.get_daily_product_sales(
        BIQueryParams(date_from=fx.ANCHOR_DATE, date_to=fx.ANCHOR_DATE)
    )
    # 3 simulated (day, product) groups + 1 real roti group = 4
    assert len(rows) == 4
    roti_rows = [r for r in rows if r["product_id"] == fx.ROTI_ID]
    real_rows = [r for r in rows if r["data_source"] == "real"]
    assert len(roti_rows) == 2
    assert len(real_rows) == 1
    # A MYT 20:00 sale is 12:00 UTC the same day, so bucketing keeps the day.
    sim_roti = next(r for r in roti_rows if r["data_source"] == "simulated")
    assert sim_roti["revenue"] == sim_roti["quantity"] * Decimal("2.50")


def test_hourly_sales_rows_have_hours_8_13_20() -> None:
    repo = FixtureSalesRepository()
    rows = repo.get_hourly_product_sales(
        BIQueryParams(date_from=fx.ANCHOR_DATE, date_to=fx.ANCHOR_DATE)
    )
    hours = {r["hour"] for r in rows}
    assert hours == {8, 13, 20}


def test_include_simulated_false_keeps_only_real() -> None:
    repo = FixtureSalesRepository()
    rows = repo.get_daily_product_sales(
        BIQueryParams(
            date_from=fx.ANCHOR_DATE,
            date_to=fx.ANCHOR_DATE,
            include_simulated=False,
        )
    )
    assert len(rows) == 1
    assert rows[0]["data_source"] == "real"


def test_data_source_counts() -> None:
    repo = FixtureSalesRepository()
    counts = repo.data_source_counts(BIQueryParams())
    assert counts.real == 1
    assert counts.simulated == fx.DAYS * 3 * 3 - 1


def test_insert_real_sale_adds_real_row() -> None:
    repo = FixtureSalesRepository()

    class _Item:
        product_id = fx.TEH_ID
        quantity = 5

    txn_time = fx.myt_to_utc(fx.ANCHOR_DATE, 21)
    new_id = repo.insert_real_sale(
        branch_id=fx.BRANCH_PJ,
        items=[_Item()],
        payment_method="cash",
        transaction_time=txn_time,
    )
    assert str(new_id) != ""
    rows = repo.get_daily_product_sales(
        BIQueryParams(date_from=fx.ANCHOR_DATE, date_to=fx.ANCHOR_DATE)
    )
    real_rows = [r for r in rows if r["data_source"] == "real"]
    assert any(r["product_name"] == "Teh Tarik" for r in real_rows)


def test_health_endpoint() -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as client:
        resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_unknown_route_returns_json_error() -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as client:
        resp = client.get("/api/bi/nonexistent")
    assert resp.status_code == 404
    body = resp.json()
    assert body["error"]["code"] == "NOT_FOUND"
