"""Database engine/session management (SQLAlchemy Core, psycopg driver).

All SQL lives in the repositories layer; services stay pure.
"""

from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.pool import QueuePool

from app.config import get_settings

_engine: Engine | None = None

# Supabase's session pooler caps concurrent clients at 15 (EMAXCONNSESSION)
# and that budget is shared with the Next app and dev machines. A shared
# connection pool with a hard ceiling keeps the bi-api inside a small,
# predictable slice of it: connections are REUSED across requests instead
# of opened fresh per request, and overflow requests queue briefly in the
# app rather than hammering the pooler into rejecting everyone.
_POOL_SIZE = 4
_MAX_OVERFLOW = 2


def get_engine() -> Engine:
    """Lazily create the engine (small shared pool, pre-ping for pooler
    connection drops). Pool checkout timeout is long: during a forecast
    cold-train other requests may queue behind the pool for minutes —
    waiting is correct, erroring at 30s produced cascading 500s."""
    global _engine
    if _engine is None:
        _engine = create_engine(
            get_settings().database_url,
            poolclass=QueuePool,
            pool_size=_POOL_SIZE,
            max_overflow=_MAX_OVERFLOW,
            pool_timeout=600,
            pool_pre_ping=True,
            connect_args={"options": "-c timezone=UTC"},
        )
    return _engine


def get_conn() -> Iterator[Engine]:
    """FastAPI dependency yielding a connection; commits on success.

    In demo mode there is no database — repositories are in-memory, and
    this dependency yields None without ever creating an engine.
    """
    if get_settings().demo_mode:
        yield None  # type: ignore[misc]
        return
    eng = get_engine()
    with eng.connect() as conn, conn.begin():
        yield conn


def dispose_engine() -> None:
    """Drop the cached engine (used by tests)."""
    global _engine
    if _engine is not None:
        _engine.dispose()
        _engine = None
