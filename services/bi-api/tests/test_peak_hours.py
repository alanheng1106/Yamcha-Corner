"""Tests for peak_hours.py against the fixture dataset."""

from __future__ import annotations

from app.schemas.common import BIQueryParams
from app.services.peak_hours import peak_hours
from tests.fixtures import fixture_data as fx
from tests.repositories_fixture import FixtureSalesRepository


def _hourly_rows() -> list[dict]:
    repo = FixtureSalesRepository()
    return repo.get_hourly_product_sales(
        BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
    )


def test_report_covers_three_products() -> None:
    report = peak_hours(_hourly_rows())
    names = {p["product_name"] for p in report["products"]}
    assert names == {"Roti Canai", "Teh Tarik", "Maggi Goreng"}


def test_peak_hours_are_8_13_20_ordered_by_share() -> None:
    """Fixture sells in three MYT blocks with 40%/30%/30% shares, so the
    top peak for every product must be hour 8, then 13 and 20."""
    report = peak_hours(_hourly_rows())
    for p in report["products"]:
        assert len(p["peak_hours"]) == 3
        assert p["peak_hours"][0]["hour"] == 8
        assert {ph["hour"] for ph in p["peak_hours"]} == {8, 13, 20}
        shares = [ph["share_pct"] for ph in p["peak_hours"]]
        assert shares == sorted(shares, reverse=True)


def test_branch_peak_hour_is_8() -> None:
    report = peak_hours(_hourly_rows())
    assert report["branch_peak_hour"] is not None
    assert report["branch_peak_hour"]["hour"] == 8


def test_weekday_weekend_split_totals() -> None:
    """Every fixture row lands in one of the two buckets; combined totals
    must equal the sum of all product totals."""
    report = peak_hours(_hourly_rows())
    total = sum(p["total_quantity"] for p in report["products"])
    ww = report["weekday_weekend"]
    assert ww["weekday_total"] + ww["weekend_total"] == total
    assert ww["weekday_total"] > 0
    assert ww["weekend_total"] > 0


def test_sales_by_hour_covers_all_hours_with_data() -> None:
    report = peak_hours(_hourly_rows())
    for p in report["products"]:
        assert set(p["sales_by_hour"].keys()) == {"8", "13", "20"}


def test_empty_input() -> None:
    report = peak_hours([])
    assert report["products"] == []
    assert report["branch_peak_hour"] is None
