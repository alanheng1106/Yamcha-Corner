"""Stockout analysis + auto supplier notification (Tier 1, spec c).

Ranks products by stockout frequency, average duration and estimated lost
sales (RM). If a product's stockouts in the lookback window exceed the
threshold (default 3 per 14 days), a supplier notification is created via
the pluggable Notifier interface — deduped so no repeat within 24h.

Pure business logic: repository rows in, dicts + notification side effects
out through the injected notifier. No HTTP, no DB.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

DEFAULT_THRESHOLD = 3
DEFAULT_LOOKBACK_DAYS = 14
DEDUPE_HOURS = 24


class Notifier(Protocol):
    """Pluggable delivery channel for supplier notifications."""

    def send(self, notification_id: Any, supplier_id: Any, message: str) -> bool:
        """Deliver the notification; returns success. Stub logs and
        returns True. TODO: real email/WhatsApp integration."""
        ...


class LoggingNotifier:
    """Stub notifier: logs the message and reports success."""

    def send(self, notification_id: Any, supplier_id: Any, message: str) -> bool:
        print(
            f"[NOTIFIER] notification={notification_id} supplier={supplier_id}: {message}"
        )
        return True


def _weekday_label(d: datetime) -> str:
    return d.strftime("%A")


def rank_stockouts(stockout_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Rank products by stockout frequency, then avg duration, then lost RM."""
    by_product: dict[Any, dict[str, Any]] = {}
    for r in stockout_rows:
        pid = r["product_id"]
        e = by_product.setdefault(
            pid,
            {
                "product_id": str(pid),
                "product_name": r["product_name"],
                "ingredient_id": (
                    str(r["ingredient_id"]) if r.get("ingredient_id") else None
                ),
                "ingredient_name": r.get("ingredient_name"),
                "stockout_count": 0,
                "total_duration_minutes": 0,
                "durations": [],
                "total_estimated_lost_sales": 0.0,
                "occurrences": [],
            },
        )
        e["stockout_count"] += 1
        dur = r.get("duration_minutes") or 0
        e["durations"].append(dur)
        e["total_duration_minutes"] += dur
        lost = r.get("estimated_lost_sales") or 0.0
        e["total_estimated_lost_sales"] += float(lost)
        e["occurrences"].append(
            {
                "occurred_at": r["occurred_at"],
                "duration_minutes": r.get("duration_minutes"),
                "estimated_lost_sales": r.get("estimated_lost_sales"),
            }
        )

    ranked = []
    for e in by_product.values():
        e["avg_duration_minutes"] = (
            round(sum(e["durations"]) / len(e["durations"]), 1)
            if e["durations"]
            else 0.0
        )
        e["total_estimated_lost_sales"] = round(e["total_estimated_lost_sales"], 2)
        e.pop("durations")
        ranked.append(e)
    ranked.sort(key=lambda e: (-e["stockout_count"], -e["total_estimated_lost_sales"]))
    return ranked


def _build_message(
    product_name: str, count: int, peak_hours: list[dict[str, Any]]
) -> str:
    peaks = ", ".join(
        f"{p['hour']:02d}:00-{(p['hour'] + 1) % 24:02d}:00 MYT" for p in peak_hours
    )
    return (
        f"URGENT: '{product_name}' ran out {count} times in the last "
        f"{DEFAULT_LOOKBACK_DAYS} days. Peak hours: {peaks or 'n/a'}. "
        f"Please increase supply or delivery frequency."
    )


def check_and_notify(
    stockout_rows: list[dict[str, Any]],
    peak_hour_rows: list[dict[str, Any]],
    create_notification: Any,
    latest_notification_for: Any,
    supplier_for_ingredient: Any,
    notifier: Notifier,
    now: datetime | None = None,
    threshold: int = DEFAULT_THRESHOLD,
    lookback_days: int = DEFAULT_LOOKBACK_DAYS,
) -> dict[str, Any]:
    """Create + send supplier notifications for products crossing the
    threshold. Returns a summary of actions taken.

    Callbacks keep this pure-ish: the router wires them to the repository.
    """
    now = now or datetime.now(UTC)
    window_start = now - timedelta(days=lookback_days)

    recent = [r for r in stockout_rows if r["occurred_at"] >= window_start]

    counts: dict[Any, list[dict[str, Any]]] = defaultdict(list)
    for r in recent:
        counts[r["product_id"]].append(r)

    # Peak hours per product from the hourly rows.
    hour_totals: dict[Any, defaultdict[int, int]] = {}
    for r in peak_hour_rows:
        h = hour_totals.setdefault(r["product_id"], defaultdict(int))
        h[int(r["hour"])] += int(r["quantity"])
    peak_by_product: dict[Any, list[dict[str, Any]]] = {}
    for pid, hours in hour_totals.items():
        ranked = sorted(hours.items(), key=lambda kv: (-kv[1], kv[0]))[:3]
        peak_by_product[pid] = [{"hour": h, "quantity": q} for h, q in ranked]

    notifications_created: list[dict[str, Any]] = []
    skipped_dedupe: list[str] = []
    skipped_below_threshold: list[str] = []

    for pid, events in counts.items():
        product_name = events[0]["product_name"]
        if len(events) <= threshold:
            skipped_below_threshold.append(product_name)
            continue
        ingredient_id = events[0].get("ingredient_id")
        if ingredient_id is None:
            # No ingredient linkage -> no supplier to notify.
            skipped_below_threshold.append(f"{product_name} (no ingredient)")
            continue
        supplier_id = supplier_for_ingredient(ingredient_id)
        if supplier_id is None:
            skipped_below_threshold.append(f"{product_name} (no supplier)")
            continue

        last = latest_notification_for(supplier_id, ingredient_id)
        if last is not None and (now - last) < timedelta(hours=DEDUPE_HOURS):
            skipped_dedupe.append(product_name)
            continue

        message = _build_message(
            product_name, len(events), peak_by_product.get(pid, [])
        )
        nid = create_notification(
            supplier_id, ingredient_id, message, "stockout_threshold"
        )
        sent = notifier.send(nid, supplier_id, message)
        notifications_created.append(
            {
                "notification_id": str(nid),
                "supplier_id": str(supplier_id),
                "product": product_name,
                "sent": sent,
            }
        )

    return {
        "window_days": lookback_days,
        "threshold": threshold,
        "notifications_created": notifications_created,
        "skipped_dedupe": skipped_dedupe,
        "skipped_below_threshold": skipped_below_threshold,
    }
