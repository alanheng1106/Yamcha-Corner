"""Peak-hour analysis (Tier 1, spec b).

Sales by hour (0-23) per product, top 3 peak hours per product, the
branch's overall peak hour, and the weekday vs weekend split.

Pure functions: repository rows in, plain dicts out.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any

WEEKEND_DAYS = {5, 6}  # Saturday, Sunday (Python weekday(): Mon=0)


def _hour_rows_by_product(
    hourly_rows: list[dict[str, Any]],
) -> dict[Any, dict[str, Any]]:
    """Aggregate rows -> {product_id: {product_name, hour -> total quantity}}."""
    out: dict[Any, dict[str, Any]] = {}
    for r in hourly_rows:
        pid = r["product_id"]
        entry = out.setdefault(
            pid, {"product_name": r["product_name"], "by_hour": defaultdict(int)}
        )
        entry["by_hour"][int(r["hour"])] += int(r["quantity"])
    return out


def peak_hours(hourly_rows: list[dict[str, Any]], top_n: int = 3) -> dict[str, Any]:
    """Full peak-hour report from hourly sales rows."""
    if not hourly_rows:
        return {
            "products": [],
            "branch_peak_hour": None,
            "weekday_weekend": {"weekday": {}, "weekend": {}},
        }

    by_product = _hour_rows_by_product(hourly_rows)

    products: list[dict[str, Any]] = []
    total_by_hour: defaultdict[int, int] = defaultdict(int)
    weekday_by_hour: defaultdict[int, int] = defaultdict(int)
    weekend_by_hour: defaultdict[int, int] = defaultdict(int)

    for pid, entry in sorted(
        by_product.items(), key=lambda kv: -sum(kv[1]["by_hour"].values())
    ):
        hours = entry["by_hour"]
        for h, q in hours.items():
            total_by_hour[h] += q
        ranked = sorted(hours.items(), key=lambda kv: (-kv[1], kv[0]))
        top = [
            {
                "hour": h,
                "quantity": q,
                "share_pct": round(q / sum(hours.values()) * 100, 1),
            }
            for h, q in ranked[:top_n]
        ]
        products.append(
            {
                "product_id": str(pid),
                "product_name": entry["product_name"],
                "total_quantity": sum(hours.values()),
                "sales_by_hour": {str(h): q for h, q in sorted(hours.items())},
                "peak_hours": top,
            }
        )

    branch_peak = (
        max(total_by_hour.items(), key=lambda kv: kv[1]) if total_by_hour else None
    )

    # Weekday vs weekend split from the day each row occurred on.
    for r in hourly_rows:
        dow = r["day"].weekday()
        bucket = weekend_by_hour if dow in WEEKEND_DAYS else weekday_by_hour
        bucket[int(r["hour"])] += int(r["quantity"])

    def _shape(d: defaultdict[int, int]) -> dict[str, int]:
        return {str(h): q for h, q in sorted(d.items())}

    return {
        "products": products,
        "branch_peak_hour": (
            {"hour": branch_peak[0], "quantity": branch_peak[1]}
            if branch_peak
            else None
        ),
        "weekday_weekend": {
            "weekday": _shape(weekday_by_hour),
            "weekend": _shape(weekend_by_hour),
            "weekday_total": sum(weekday_by_hour.values()),
            "weekend_total": sum(weekend_by_hour.values()),
        },
    }
