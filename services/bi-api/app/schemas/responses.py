"""Response-building helpers shared by routers.

Keeps every endpoint on the same envelope:
{"data": ..., "meta": {generated_at, range_from, range_to, data_sources}}
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, Field


class DataSourcesModel(BaseModel):
    real: int = 0
    simulated: int = 0


class MetaModel(BaseModel):
    generated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    range_from: Any = None
    range_to: Any = None
    data_sources: DataSourcesModel = Field(default_factory=DataSourcesModel)


def build_meta(
    real: int = 0,
    simulated: int = 0,
    range_from: Any = None,
    range_to: Any = None,
) -> dict[str, Any]:
    """Meta section of the envelope, with data_source counts so the UI can
    render its 'Simulated data' badge."""
    return MetaModel(
        range_from=range_from,
        range_to=range_to,
        data_sources=DataSourcesModel(real=real, simulated=simulated),
    ).model_dump(mode="json")


def envelope(data: Any, meta: dict[str, Any]) -> dict[str, Any]:
    return {"data": data, "meta": meta}
