"""Tests for stockout.py: ranking + threshold notification with dedupe."""

from __future__ import annotations

from datetime import datetime, timedelta

from app.schemas.common import BIQueryParams
from app.services.stockout import (
    DEFAULT_THRESHOLD,
    LoggingNotifier,
    check_and_notify,
    rank_stockouts,
)
from tests.fixtures import fixture_data as fx
from tests.repositories_fixture import FixtureStockoutRepository


def _stockout_rows() -> list[dict]:
    repo = FixtureStockoutRepository()
    return repo.get_stockouts(
        BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
    )


def _now() -> datetime:
    # "Now" just after the anchor day so all fixture stockouts fall in the
    # 14-day lookback window deterministically.
    return fx.myt_to_utc(fx.ANCHOR_DATE, 23)


def test_ranking_roti_first_with_4_events() -> None:
    ranked = rank_stockouts(_stockout_rows())
    assert ranked[0]["product_name"] == "Roti Canai"
    assert ranked[0]["stockout_count"] == 4
    assert ranked[1]["product_name"] == "Teh Tarik"
    assert ranked[1]["stockout_count"] == 1


def test_ranking_averages_and_lost_sales() -> None:
    ranked = rank_stockouts(_stockout_rows())
    roti = ranked[0]
    # Durations 45, 30, 60, 35 -> avg 42.5
    assert roti["avg_duration_minutes"] == 42.5
    # Lost sales 38.50 + 25 + 50 + 29 = 142.50
    assert roti["total_estimated_lost_sales"] == 142.50
    assert len(roti["occurrences"]) == 4


def test_notification_created_when_threshold_crossed() -> None:
    repo = FixtureStockoutRepository()
    hourly = _peak_rows()
    result = check_and_notify(
        stockout_rows=repo.get_stockouts(
            BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
        ),
        peak_hour_rows=hourly,
        create_notification=repo.create_supplier_notification,
        latest_notification_for=repo.latest_notification_for,
        supplier_for_ingredient=_supplier_for_ingredient,
        notifier=LoggingNotifier(),
        now=_now(),
    )
    assert len(result["notifications_created"]) == 1
    note = result["notifications_created"][0]
    assert note["product"] == "Roti Canai"
    assert note["supplier_id"] == str(fx.SUPPLIER_A_ID)
    assert note["sent"] is True
    assert "Teh Tarik" in result["skipped_below_threshold"]


def test_notification_message_contains_count_and_peak_hours() -> None:
    repo = FixtureStockoutRepository()
    check_and_notify(
        stockout_rows=repo.get_stockouts(
            BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
        ),
        peak_hour_rows=_peak_rows(),
        create_notification=repo.create_supplier_notification,
        latest_notification_for=repo.latest_notification_for,
        supplier_for_ingredient=_supplier_for_ingredient,
        notifier=LoggingNotifier(),
        now=_now(),
    )
    msg = repo.notifications[0]["message"]
    assert "Roti Canai" in msg
    assert "4 times" in msg
    assert "08:00-09:00" in msg  # top peak hour appears in the message


def test_dedupe_within_24h() -> None:
    """Second call within 24h must NOT create a new notification."""
    now = _now()
    repo = FixtureStockoutRepository(clock=now)
    rows = repo.get_stockouts(
        BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
    )
    args = {
        "stockout_rows": rows,
        "peak_hour_rows": _peak_rows(),
        "create_notification": repo.create_supplier_notification,
        "latest_notification_for": repo.latest_notification_for,
        "supplier_for_ingredient": _supplier_for_ingredient,
        "notifier": LoggingNotifier(),
        "now": now,
    }
    first = check_and_notify(**args)
    second = check_and_notify(**args)
    assert len(first["notifications_created"]) == 1
    assert len(second["notifications_created"]) == 0
    assert "Roti Canai" in second["skipped_dedupe"]
    assert len(repo.notifications) == 1  # only one row ever created


def test_dedupe_expires_after_24h() -> None:
    """A call more than 24h later creates a fresh notification."""
    now = _now()
    repo = FixtureStockoutRepository(clock=now)
    rows = repo.get_stockouts(
        BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
    )
    base = {
        "stockout_rows": rows,
        "peak_hour_rows": _peak_rows(),
        "create_notification": repo.create_supplier_notification,
        "latest_notification_for": repo.latest_notification_for,
        "supplier_for_ingredient": _supplier_for_ingredient,
        "notifier": LoggingNotifier(),
    }
    check_and_notify(**base, now=now)
    repo._clock = now + timedelta(hours=25)  # advance the repo's clock too
    later = check_and_notify(**base, now=now + timedelta(hours=25))
    assert len(later["notifications_created"]) == 1
    assert len(repo.notifications) == 2


def test_threshold_is_configurable() -> None:
    """With threshold 4, roti (4 events, <= threshold) no longer notifies."""
    repo = FixtureStockoutRepository()
    result = check_and_notify(
        stockout_rows=repo.get_stockouts(
            BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
        ),
        peak_hour_rows=_peak_rows(),
        create_notification=repo.create_supplier_notification,
        latest_notification_for=repo.latest_notification_for,
        supplier_for_ingredient=_supplier_for_ingredient,
        notifier=LoggingNotifier(),
        now=_now(),
        threshold=4,
    )
    assert result["notifications_created"] == []
    assert "Roti Canai" in result["skipped_below_threshold"]
    assert DEFAULT_THRESHOLD == 3


def test_old_stockouts_outside_lookback_ignored() -> None:
    """Only Teh Tarik remains if the window starts after roti's events."""
    repo = FixtureStockoutRepository()
    result = check_and_notify(
        stockout_rows=repo.get_stockouts(
            BIQueryParams(
                date_from=fx.ANCHOR_DATE - timedelta(days=6), date_to=fx.ANCHOR_DATE
            )
        ),
        peak_hour_rows=_peak_rows(),
        create_notification=repo.create_supplier_notification,
        latest_notification_for=repo.latest_notification_for,
        supplier_for_ingredient=_supplier_for_ingredient,
        notifier=LoggingNotifier(),
        now=_now(),
    )
    assert result["notifications_created"] == []
    assert "Teh Tarik" in result["skipped_below_threshold"]


def _peak_rows() -> list[dict]:
    from tests.repositories_fixture import FixtureSalesRepository

    repo = FixtureSalesRepository()
    return repo.get_hourly_product_sales(
        BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
    )


def _supplier_for_ingredient(ingredient_id: object) -> object:
    for i in fx.INGREDIENTS:
        if i["id"] == ingredient_id:
            return i["supplier_id"]
    return None
