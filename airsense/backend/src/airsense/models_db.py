"""SQLAlchemy 2 ORM models for AirSense."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from airsense.db import Base


class Station(Base):
    """Air quality monitoring station or proxy grid point."""

    __tablename__ = "stations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False)


class Reading(Base):
    """Hourly air quality readings per station."""

    __tablename__ = "readings"

    station_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("stations.id", ondelete="CASCADE"),
        primary_key=True,
    )
    ts_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    pm25: Mapped[float | None] = mapped_column(Float, nullable=True)
    pm10: Mapped[float | None] = mapped_column(Float, nullable=True)
    no2: Mapped[float | None] = mapped_column(Float, nullable=True)
    o3: Mapped[float | None] = mapped_column(Float, nullable=True)

    __table_args__ = (Index("ix_readings_ts_utc", "ts_utc"),)


class Weather(Base):
    """Hourly meteorological observations and forecasts by rounded coordinates."""

    __tablename__ = "weather"

    lat: Mapped[float] = mapped_column(Float, primary_key=True)
    lon: Mapped[float] = mapped_column(Float, primary_key=True)
    ts_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    temp: Mapped[float | None] = mapped_column(Float, nullable=True)
    rh: Mapped[float | None] = mapped_column(Float, nullable=True)
    wind_spd: Mapped[float | None] = mapped_column(Float, nullable=True)
    wind_dir: Mapped[float | None] = mapped_column(Float, nullable=True)
    pressure: Mapped[float | None] = mapped_column(Float, nullable=True)
    precip: Mapped[float | None] = mapped_column(Float, nullable=True)


class Forecast(Base):
    """Direct multi-horizon PM2.5 predictions."""

    __tablename__ = "forecasts"

    station_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("stations.id", ondelete="CASCADE"),
        primary_key=True,
    )
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    target_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    horizon_h: Mapped[int] = mapped_column(Integer, primary_key=True)
    pm25_pred: Mapped[float] = mapped_column(Float, nullable=False)
    model_ver: Mapped[str] = mapped_column(String(64), nullable=False)


class Subscription(Base):
    """Telegram alert subscriptions for Hyderabad localities."""

    __tablename__ = "subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    chat_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    locality: Mapped[str] = mapped_column(String(128), nullable=False)
    threshold: Mapped[int] = mapped_column(Integer, nullable=False)
    last_alert_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
