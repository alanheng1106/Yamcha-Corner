"""FastAPI control API so the dashboard can have a "Simulate" panel.

    uvicorn app.main:app --port 8001

Endpoints (all responses: {"data": ..., "meta": {...}}; errors: {"error": {...}}):
    GET  /health
    POST /api/sim/backfill      {days, seed}
    POST /api/sim/advance-day
    POST /api/sim/live/start    {speed}
    POST /api/sim/live/stop
    GET  /api/sim/status
    POST /api/sim/scenario      {...knobs}
    POST /api/sim/reset
"""

from __future__ import annotations

import threading

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from gen.config import DEFAULT_DAYS, DEFAULT_SEED
from gen.dynamic import load_scenario, run_advance_day, run_live, save_scenario

app = FastAPI(title="Yamcha Corner Data-Gen", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # dev only: the Next.js dashboard calls this locally
    allow_methods=["*"],
    allow_headers=["*"],
)

# live-mode runner state (a background thread + stop flag)
_live_lock = threading.Lock()
_live_thread: threading.Thread | None = None
_live_stop = threading.Event()
_live_last: dict = {}


class BackfillIn(BaseModel):
    days: int = Field(default=DEFAULT_DAYS, ge=7, le=365)
    seed: int = DEFAULT_SEED
    demand_multiplier: float = Field(default=1.0, gt=0, le=10)


class LiveIn(BaseModel):
    speed: float = Field(default=60.0, gt=0, le=3600)


class ScenarioIn(BaseModel):
    demand_multiplier: float | None = Field(default=None, gt=0, le=10)
    waste_rate: float | None = Field(default=None, gt=0, le=10)
    trend_overrides: dict[str, str] | None = None  # {"Milo Ais": "down", ...}
    forced_stockouts: list[dict] | None = None      # [{"product": "...", "date": "YYYY-MM-DD", "hour": 12}]
    supplier_lateness: dict[str, str] | None = None  # {"Green Valley Veg Supply": "on_time"}


def ok(data, **meta) -> dict:
    return {"data": data, "meta": {**meta}}


def err(code: str, message: str) -> dict:
    return {"error": {"code": code, "message": message}}


@app.get("/health")
def health() -> dict:
    return ok({"status": "up", "service": "data-gen"})


@app.post("/api/sim/backfill")
def backfill(body: BackfillIn) -> dict:
    from gen.backfill import run_backfill

    try:
        stats = run_backfill(
            days=body.days, seed=body.seed,
            demand_multiplier=body.demand_multiplier,
        )
    except RuntimeError as exc:
        return err("db_unconfigured", str(exc))
    return ok(stats, days=body.days, seed=body.seed)


@app.post("/api/sim/advance-day")
def advance_day() -> dict:
    try:
        stats = run_advance_day()
    except RuntimeError as exc:
        return err("db_unconfigured", str(exc))
    return ok(stats)


@app.post("/api/sim/live/start")
def live_start(body: LiveIn) -> dict:
    global _live_thread
    with _live_lock:
        if _live_thread is not None and _live_thread.is_alive():
            return err("live_already_running", "Live mode is already running")
        _live_stop.clear()

        def _worker() -> None:
            global _live_last
            try:
                _live_last = run_live(speed=body.speed)
            except Exception as exc:  # noqa: BLE001
                _live_last = {"error": str(exc)}

        _live_thread = threading.Thread(target=_worker, daemon=True)
        _live_thread.start()
    return ok({"running": True, "speed": body.speed})


@app.post("/api/sim/live/stop")
def live_stop() -> dict:
    with _live_lock:
        _live_stop.set()
        running = bool(_live_thread and _live_thread.is_alive())
    return ok({"stopped": True, "was_running": running})


@app.get("/api/sim/status")
def status() -> dict:
    with _live_lock:
        live_running = bool(_live_thread and _live_thread.is_alive())
        last = dict(_live_last) if _live_last else None
    return ok({
        "live_running": live_running,
        "live_last_result": last,
        "scenario": load_scenario(),
    })


@app.post("/api/sim/scenario")
def scenario(body: ScenarioIn) -> dict:
    current = load_scenario()
    updates = body.model_dump(exclude_none=True)
    current.update(updates)
    save_scenario(current)
    return ok(current)


@app.post("/api/sim/reset")
def reset() -> dict:
    from gen.db import delete_simulated, get_engine

    try:
        deleted = delete_simulated(get_engine())
    except RuntimeError as exc:
        return err("db_unconfigured", str(exc))
    return ok({"deleted": deleted}, note="Only data_source='simulated' rows were removed.")
