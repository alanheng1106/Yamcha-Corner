"""Application configuration loaded from environment (.env supported)."""

from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

# Fixed by the data contract: all day/hour bucketing happens in MYT.
APP_TIMEZONE = "Asia/Kuala_Lumpur"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/postgres"
    cors_origins: str = "*"

    # Demo mode: serve the deterministic simulated dataset through the
    # in-memory repositories with no database. Every row is
    # data_source='simulated' (except POSTed real rows), so the UI keeps
    # its "Simulated data" badge. Meant for local demos before the
    # Supabase credentials / Person 3's sales data exist.
    demo_mode: bool = False

    # Stockout auto-notification tuning (assumption 6, confirmed thresholds)
    stockout_notification_threshold: int = 3
    stockout_lookback_days: int = 14
    notification_dedupe_hours: int = 24

    forecast_cache_enabled: bool = True

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
