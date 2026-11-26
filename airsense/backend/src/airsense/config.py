"""Application configuration loaded strictly from environment variables."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for AirSense loaded from env / .env."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = Field(default="sqlite:///./airsense.db")
    openaq_api_key: str | None = Field(default=None)
    gemini_api_key: str | None = Field(default=None)
    telegram_bot_token: str | None = Field(default=None)
    cors_origins: str = Field(default="http://localhost:5173,http://localhost:3000")
    model_version: str = Field(default="v0.1.0")
    log_level: str = Field(default="INFO")

    # Hyderabad core bounding center (Gachibowli / Hyderabad metro)
    hyderabad_lat: float = Field(default=17.3850)
    hyderabad_lon: float = Field(default=78.4867)
    openaq_radius_m: int = Field(default=25000)

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origins."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
