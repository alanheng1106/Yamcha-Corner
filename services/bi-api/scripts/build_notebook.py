"""Generate notebooks/analytics_dashboard.ipynb.

The notebook charts the same analytics the API serves, using the demo
dataset (app/demo_data) — no database needed. Run this script to rebuild
the notebook after editing the cell sources below.
"""

from __future__ import annotations

from pathlib import Path

import nbformat as nbf

HERE = Path(__file__).resolve().parent
NOTEBOOK = HERE.parent / "notebooks" / "analytics_dashboard.ipynb"

cells: list = []

cells.append(
    nbf.v4.new_markdown_cell(
        """# Yamcha Corner — BI Analytics Dashboard (demo data)

Charts for the Business Intelligence module: **KPIs, sales trend, 7-day
product forecasts, peak hours, stockout ranking, and profit**.

Runs on the built-in deterministic simulated dataset (30 days, 3
products) — the same numbers the API serves in demo mode. **All data is
`data_source='simulated'`** except the single real sale recorded below;
every chart notes its data basis. No database required.

> Production logic lives in `app/services/*.py`; this notebook only
> visualises it. Run all cells top to bottom."""
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """%matplotlib inline
import sys
from pathlib import Path

# Make the app package importable when launched from the notebook.
sys.path.insert(0, str(Path.cwd().parent))

from app.schemas.common import BIQueryParams
from app.demo_repositories import (
    DemoSalesRepository,
    DemoStockoutRepository,
    DemoExpensesRepository,
)
from app.services.forecasting import forecast_products
from app.services.peak_hours import peak_hours
from app.services.stockout import rank_stockouts
from app.services.profit import profit_summary, predict_profit

from app import demo_data as fx

sales_repo = DemoSalesRepository()
stockout_repo = DemoStockoutRepository()
expenses_repo = DemoExpensesRepository()

params = BIQueryParams(date_from=fx.START_DATE, date_to=fx.ANCHOR_DATE)
daily = sales_repo.get_daily_product_sales(params)
hourly = sales_repo.get_hourly_product_sales(params)
stockouts = stockout_repo.get_stockouts(params)
expenses = expenses_repo.get_expenses(params)
counts = sales_repo.data_source_counts(params)
print(f"Data loaded: {counts.real} real rows, {counts.simulated} simulated rows")"""
    )
)

cells.append(
    nbf.v4.new_markdown_cell(
        """## 1. KPI summary

Yesterday's numbers, the 30-day totals, and net profit after fixed costs
(rent + salary + utilities = RM 13,700/month in the demo data)."""
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """import pandas as pd

df = pd.DataFrame(daily)
df["day"] = pd.to_datetime(df["day"])
# Repository rows carry Decimal; matplotlib/pandas plotting needs floats.
df["revenue"] = df["revenue"].astype(float)
df["cogs"] = df["cogs"].astype(float)

summary = profit_summary(daily, expenses)
totals = summary["totals"]

kpi = pd.DataFrame(
    {
        "Metric": [
            "30-day revenue (RM)",
            "30-day COGS (RM)",
            "30-day gross profit (RM)",
            "30-day operating expenses (RM)",
            "30-day net profit (RM)",
            "Avg daily revenue (RM)",
        ],
        "Value": [
            totals["revenue"],
            totals["cogs"],
            totals["gross_profit"],
            totals["operating_expenses"],
            totals["net_profit"],
            round(df.groupby("day")["revenue"].sum().mean(), 2),
        ],
    }
)
kpi.style.format({"Value": "{:,.2f}"}).hide(axis="index")"""
    )
)

cells.append(
    nbf.v4.new_markdown_cell(
        "## 2. Daily sales trend (revenue by day, stacked by product)"
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """import matplotlib.pyplot as plt

pivot = df.pivot_table(index="day", columns="product_name", values="revenue", aggfunc="sum").fillna(0)

fig, ax = plt.subplots(figsize=(11, 4.5))
pivot.plot.area(ax=ax, alpha=0.85)
ax.set_title("Daily revenue by product (RM) — simulated data", fontsize=13)
ax.set_xlabel("")
ax.set_ylabel("Revenue (RM)")
ax.legend(loc="upper left", frameon=False)
ax.grid(axis="y", alpha=0.3)
fig.tight_layout()
plt.show()"""
    )
)

cells.append(
    nbf.v4.new_markdown_cell(
        """## 3. AI forecast: next 7 days per product

Holt-Winters with weekly seasonality (fallback: moving average +
day-of-week factors). Shaded band = ~95% interval. The insight line under
each chart is the same string the API returns."""
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """forecasts = forecast_products(daily, horizon=7)

fig, axes = plt.subplots(1, len(forecasts), figsize=(14, 4.2), sharey=False)
if len(forecasts) == 1:
    axes = [axes]

for ax, f in zip(axes, forecasts):
    pts = pd.DataFrame(f["points"])
    pts["day"] = pd.to_datetime(pts["day"])
    hist = df[df["product_name"] == f["product_name"]].groupby("day")["quantity"].sum().tail(14)

    ax.plot(hist.index, hist.values, color="#7f8c8d", label="history (last 14d)")
    ax.plot(pts["day"], pts["quantity"], color="#2980b9", marker="o", ms=3, label="forecast")
    ax.fill_between(pts["day"], pts["lower"], pts["upper"], color="#2980b9", alpha=0.2)
    ax.set_title(f"{f['product_name']}\\n{f['trend'].upper()} {f['pct_change']:+.0f}% · {f['method']}", fontsize=10)
    ax.tick_params(axis="x", rotation=45, labelsize=8)
    ax.grid(alpha=0.3)

axes[0].legend(loc="lower left", fontsize=8, frameon=False)
fig.suptitle("7-day sales forecast per product — simulated history", fontsize=13)
fig.tight_layout()
plt.show()

for f in forecasts:
    print(f"• {f['insight']}")"""
    )
)

cells.append(
    nbf.v4.new_markdown_cell(
        "## 4. Peak hours (when to prep more)"
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """report = peak_hours(hourly)

hourly_totals = pd.DataFrame(
    [
        (p["product_name"], int(h), q)
        for p in report["products"]
        for h, q in p["sales_by_hour"].items()
    ],
    columns=["product", "hour", "quantity"],
)
pivot_h = hourly_totals.pivot(index="hour", columns="product", values="quantity").fillna(0)

fig, ax = plt.subplots(figsize=(11, 4.5))
pivot_h.plot.bar(ax=ax, width=0.8)
ax.set_title(f"Sales by hour (MYT) — branch peak: {report['branch_peak_hour']['hour']}:00 — simulated data", fontsize=13)
ax.set_xlabel("Hour of day (Asia/Kuala_Lumpur)")
ax.set_ylabel("Units sold")
ax.set_xticklabels([f"{h}:00" for h in pivot_h.index], rotation=0)
ax.legend(loc="upper right", frameon=False)
ax.grid(axis="y", alpha=0.3)
fig.tight_layout()
plt.show()

ww = report["weekday_weekend"]
print(f"Weekday total: {ww['weekday_total']:,} units · Weekend total: {ww['weekend_total']:,} units")"""
    )
)

cells.append(
    nbf.v4.new_markdown_cell(
        "## 5. Stockouts — what runs out and what it costs (RM)"
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """ranked = rank_stockouts(stockouts)
rank_df = pd.DataFrame(
    [
        {
            "Product": r["product_name"],
            "Stockouts": r["stockout_count"],
            "Avg duration (min)": r["avg_duration_minutes"],
            "Est. lost sales (RM)": r["total_estimated_lost_sales"],
        }
        for r in ranked
    ]
)

fig, ax = plt.subplots(figsize=(9, 3.5))
ax.barh(rank_df["Product"], rank_df["Stockouts"], color="#c0392b", alpha=0.85)
ax.set_title("Stockout frequency (last 14 days) — simulated data", fontsize=13)
ax.set_xlabel("Times the product ran out")
ax.invert_yaxis()
for i, row in rank_df.iterrows():
    ax.text(row["Stockouts"] + 0.05, i, f"RM {row['Est. lost sales (RM)']:.2f} lost", va="center", fontsize=9)
ax.grid(axis="x", alpha=0.3)
fig.tight_layout()
plt.show()

rank_df.head()"""
    )
)

cells.append(
    nbf.v4.new_markdown_cell(
        "## 6. Profit: revenue, COGS, expenses, net"
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """daily_profit = pd.DataFrame(summary["periods"]["daily"])
daily_profit["period"] = pd.to_datetime(daily_profit["period"])

fig, ax = plt.subplots(figsize=(11, 4.5))
ax.plot(daily_profit["period"], daily_profit["revenue"], color="#27ae60", label="revenue")
ax.plot(daily_profit["period"], daily_profit["cogs"], color="#e67e22", label="COGS")
ax.fill_between(
    daily_profit["period"],
    daily_profit["gross_profit"],
    daily_profit["gross_profit"] - daily_profit["operating_expenses"],
    where=daily_profit["operating_expenses"] > 0,
    color="#c0392b",
    alpha=0.35,
    label="fixed expenses (rent/salary/utilities)",
)
ax.plot(daily_profit["period"], daily_profit["net_profit"], color="#2c3e50", lw=2, label="net profit")
ax.set_title("Daily profit breakdown (RM) — simulated data", fontsize=13)
ax.set_ylabel("RM")
ax.legend(loc="lower right", frameon=False)
ax.grid(alpha=0.3)
fig.tight_layout()
plt.show()"""
    )
)

cells.append(
    nbf.v4.new_markdown_cell(
        "## 7. 30-day profit prediction"
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """prediction = predict_profit(daily, expenses)
pred = pd.DataFrame(
    {
        "Component": [
            "Predicted revenue",
            "Predicted COGS",
            "Fixed expenses (pro-rated)",
            "Predicted NET profit",
        ],
        "RM": [
            prediction["predicted_revenue"],
            prediction["predicted_cogs"],
            prediction["fixed_expenses"],
            prediction["predicted_net_profit"],
        ],
    }
)

fig, ax = plt.subplots(figsize=(8, 3.5))
colors = ["#27ae60", "#e67e22", "#c0392b", "#2c3e50"]
ax.bar(pred["Component"], pred["RM"], color=colors, alpha=0.85)
ax.axhline(0, color="black", lw=0.8)
ax.set_title("30-day profit prediction (RM) — simulated history", fontsize=13)
ax.set_ylabel("RM")
for i, v in enumerate(pred["RM"]):
    ax.text(i, v + max(abs(pred["RM"])) * 0.02, f"RM {v:,.0f}", ha="center", fontsize=9)
ax.grid(axis="y", alpha=0.3)
fig.tight_layout()
plt.show()

print("Assumptions:")
for a in prediction["assumptions"]:
    print(f"  – {a}")"""
    )
)

cells.append(
    nbf.v4.new_markdown_cell(
        """## 8. Try it live

Record a real sale (as the API's `POST /api/bi/sales` would) and watch it
appear on top of the simulated base — the "real data layered on top"
design. Run the cell, then re-run sections 2–3 to see the update."""
    )
)

cells.append(
    nbf.v4.new_code_cell(
        """from datetime import UTC, datetime
from app.repositories.interfaces import SaleItemInput

# Record 3 roti + 2 teh tarik "sold now" (real rows).
txn_id = sales_repo.insert_real_sale(
    branch_id=fx.BRANCH_PJ,
    items=[
        SaleItemInput(product_id=fx.ROTI_ID, quantity=3),
        SaleItemInput(product_id=fx.TEH_ID, quantity=2),
    ],
    payment_method="cash",
    transaction_time=datetime.now(UTC),
)
counts_after = sales_repo.data_source_counts(BIQueryParams())
print(f"Sale recorded: {txn_id}")
print(f"Now {counts_after.real} real rows on top of {counts_after.simulated} simulated rows")"""
    )
)

nb = nbf.v4.new_notebook(cells=cells)
nb.metadata["kernelspec"] = {
    "display_name": "Python 3",
    "language": "python",
    "name": "python3",
}

NOTEBOOK.parent.mkdir(parents=True, exist_ok=True)
nbf.write(nb, NOTEBOOK)
print(f"Notebook written: {NOTEBOOK}")
