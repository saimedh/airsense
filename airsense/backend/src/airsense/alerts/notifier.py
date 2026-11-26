"""Hourly Telegram alert notifier checking next 6h forecast against thresholds."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session
from telegram import Bot

from airsense.config import get_settings
from airsense.db import create_db_engine, create_session_factory
from airsense.models_db import Subscription
from airsense.services.advice import get_health_advice
from airsense.services.forecast import get_forecast_48h

logger = logging.getLogger(__name__)
IST = ZoneInfo("Asia/Kolkata")
ALERT_COOLDOWN_HOURS = 12


class MessageSender(Protocol):
    """Protocol satisfied by telegram.Bot and test mocks."""

    async def send_message(self, chat_id: str, text: str) -> object:
        """Send an alert text message to a Telegram chat."""


@dataclass(frozen=True)
class NotifierResult:
    """Summary counts from an hourly notification sweep."""

    checked: int
    sent: int
    skipped_cooldown: int
    skipped_below_threshold: int


async def run_hourly_notifier(
    session: Session,
    sender: MessageSender,
    now: datetime | None = None,
) -> NotifierResult:
    """Check active subscriptions against next 6h forecast and notify with 12h cooldown."""
    ref_now = (now or datetime.now(UTC)).astimezone(UTC)
    subs = session.scalars(select(Subscription).where(Subscription.active.is_(True))).all()

    checked = 0
    sent = 0
    skipped_cooldown = 0
    skipped_below = 0

    for sub in subs:
        checked += 1
        if sub.last_alert_at is not None:
            last_dt = (
                sub.last_alert_at.replace(tzinfo=UTC)
                if sub.last_alert_at.tzinfo is None
                else sub.last_alert_at.astimezone(UTC)
            )
            if (ref_now - last_dt) < timedelta(hours=ALERT_COOLDOWN_HOURS):
                skipped_cooldown += 1
                continue

        try:
            forecast = get_forecast_48h(session, location=sub.locality, hours=6, now=ref_now)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Notifier forecast lookup failed for %s: %s", sub.locality, exc)
            continue

        if not forecast.points:
            continue

        peak = max(forecast.points, key=lambda p: p.aqi)
        if peak.aqi <= sub.threshold:
            skipped_below += 1
            continue

        advice = get_health_advice("general", peak.aqi)
        peak_ist = peak.target_ts.astimezone(IST).strftime("%I:%M %p IST")
        msg = (
            f"AirSense Alert — {forecast.locality}\n"
            f"Forecast peak in next 6h: AQI {peak.aqi} ({peak.category}) around {peak_ist} "
            f"(PM2.5 {peak.pm25_pred} µg/m³).\n"
            f"Threshold: {sub.threshold}. {advice.verdict}.\n"
            f"{advice.disclaimer}"
        )
        await sender.send_message(chat_id=sub.chat_id, text=msg)
        sub.last_alert_at = ref_now
        session.commit()
        sent += 1

    return NotifierResult(
        checked=checked,
        sent=sent,
        skipped_cooldown=skipped_cooldown,
        skipped_below_threshold=skipped_below,
    )


def main() -> int:
    """CLI entrypoint for hourly alert checks."""
    settings = get_settings()
    if not settings.telegram_bot_token:
        raise RuntimeError("TELEGRAM_BOT_TOKEN must be set to run notifier.")
    engine = create_db_engine(settings.database_url)
    factory = create_session_factory(engine)
    bot = Bot(token=settings.telegram_bot_token)
    with factory() as session:
        res = asyncio.run(run_hourly_notifier(session=session, sender=bot))
    print(res)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
