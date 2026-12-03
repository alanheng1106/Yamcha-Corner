"""Database engine/session management (SQLAlchemy Core, psycopg driver).

All SQL lives in the repositories layer; services stay pure.
"""

from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.pool import NullPool

from app.config import get_settings

_engine: Engine | None = None


def get_engine() -> Engine:
    """Lazily create the engine (NullPool: serverless-friendly, short-lived
    connections through the Supabase pooler)."""
    global _engine
    if _engine is None:
        _engine = create_engine(
            get_settings().database_url,
            poolclass=NullPool,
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
