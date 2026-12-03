"""Shared request schemas: the standard query parameter set."""

from __future__ import annotations

import uuid
from datetime import date

from pydantic import BaseModel, Field


class BIQueryParams(BaseModel):
    """Standard GET /api/bi/* query parameters.

    branch_id/product_id omitted -> aggregate across all.
    include_simulated default true (synthetic data is the default store).
    """

    branch_id: uuid.UUID | None = None
    product_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None
    include_simulated: bool = True


class SaleItemIn(BaseModel):
    product_id: uuid.UUID
    quantity: int = Field(gt=0, le=10_000)


class SaleEntryIn(BaseModel):
    """POST /api/bi/sales quick entry."""

    branch_id: uuid.UUID
    items: list[SaleItemIn] = Field(min_length=1, max_length=100)
    payment_method: str = Field(default="cash", pattern="^(cash|card|ewallet|qr)$")
