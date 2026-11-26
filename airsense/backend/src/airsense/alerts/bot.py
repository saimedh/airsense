"""Telegram bot handlers for /start, /subscribe, /unsubscribe, and /now."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from telegram import Update
from telegram.ext import Application, CommandHandler, ContextTypes

from airsense.config import get_settings
from airsense.db import create_db_engine, create_session_factory
from airsense.models_db import Subscription
from airsense.services.advice import get_health_advice
from airsense.services.forecast import get_current_aqi
from airsense.services.locality import LocalityNotFoundError, resolve_locality


class AirSenseBotHandlers:
    """Testable command handlers for the AirSense Telegram bot."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    async def cmd_start(self, update: Update, _context: ContextTypes.DEFAULT_TYPE) -> str:
        """Handle /start command."""
        msg = (
            "Welcome to AirSense Hyderabad.\n"
            "Commands:\n"
            "• /now <locality> — Current CPCB AQI & advice\n"
            "• /subscribe <locality> <threshold> — Alert when 6h forecast exceeds AQI\n"
            "• /unsubscribe — Pause your active alerts"
        )
        if update.effective_message is not None:
            await update.effective_message.reply_text(msg)
        return msg

    async def cmd_subscribe(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> str:
        """Handle /subscribe <locality> <threshold>."""
        args = list(context.args or [])
        if len(args) < 2:
            reply = "Usage: /subscribe <locality> <threshold> (example: /subscribe Gachibowli 150)"
            if update.effective_message is not None:
                await update.effective_message.reply_text(reply)
            return reply

        try:
            threshold = int(args[-1])
        except ValueError:
            reply = "Threshold must be an integer AQI between 25 and 500."
            if update.effective_message is not None:
                await update.effective_message.reply_text(reply)
            return reply

        if not (25 <= threshold <= 500):
            reply = "Threshold must be between 25 and 500."
            if update.effective_message is not None:
                await update.effective_message.reply_text(reply)
            return reply

        locality_query = " ".join(args[:-1])
        try:
            loc = resolve_locality(locality_query, enable_geocoding=False)
        except LocalityNotFoundError as exc:
            reply = f"Unknown locality '{locality_query}'. Try: {', '.join(exc.suggestions)}"
            if update.effective_message is not None:
                await update.effective_message.reply_text(reply)
            return reply

        chat_id = str(update.effective_chat.id) if update.effective_chat else "unknown"
        with self._session_factory() as session:
            sub = Subscription(
                chat_id=chat_id,
                locality=loc.name,
                threshold=threshold,
                active=True,
            )
            session.add(sub)
            session.commit()

        reply = f"Subscribed to {loc.name} alerts when 6h forecast AQI > {threshold}."
        if update.effective_message is not None:
            await update.effective_message.reply_text(reply)
        return reply

    async def cmd_unsubscribe(self, update: Update, _context: ContextTypes.DEFAULT_TYPE) -> str:
        """Handle /unsubscribe command."""
        chat_id = str(update.effective_chat.id) if update.effective_chat else "unknown"
        with self._session_factory() as session:
            subs = session.scalars(
                select(Subscription).where(
                    Subscription.chat_id == chat_id,
                    Subscription.active.is_(True),
                )
            ).all()
            for sub in subs:
                sub.active = False
            session.commit()
            count = len(subs)

        reply = (
            f"Paused {count} active alert subscription(s)."
            if count > 0
            else "You have no active alert subscriptions."
        )
        if update.effective_message is not None:
            await update.effective_message.reply_text(reply)
        return reply

    async def cmd_now(self, update: Update, context: ContextTypes.DEFAULT_TYPE) -> str:
        """Handle /now <locality>."""
        args = list(context.args or [])
        locality_query = " ".join(args) if args else "Gachibowli"
        with self._session_factory() as session:
            try:
                data = get_current_aqi(session, location=locality_query, use_cache=False)
                advice = get_health_advice("general", data.aqi)
                stale_note = " (Warning: reading >3h old)" if data.stale else ""
                reply = (
                    f"{data.locality}: AQI {data.aqi} ({data.category}) | PM2.5 {data.pm25} µg/m³\n"
                    f"As of {data.as_of.strftime('%H:%M UTC')}{stale_note}\n"
                    f"{advice.verdict}. {advice.disclaimer}"
                )
            except LocalityNotFoundError as exc:
                reply = f"Unknown locality '{locality_query}'. Try: {', '.join(exc.suggestions)}"
            except ValueError as exc:
                reply = str(exc)

        if update.effective_message is not None:
            await update.effective_message.reply_text(reply)
        return reply


def build_telegram_application(
    token: str | None = None,
    database_url: str | None = None,
) -> Application[Any, Any, Any, Any, Any, Any]:
    """Build configured python-telegram-bot Application."""
    settings = get_settings()
    bot_token = token or settings.telegram_bot_token
    if not bot_token:
        raise ValueError("TELEGRAM_BOT_TOKEN must be configured to start the Telegram bot.")

    engine = create_db_engine(database_url or settings.database_url)
    factory = create_session_factory(engine)
    handlers = AirSenseBotHandlers(factory)

    app = Application.builder().token(bot_token).build()
    app.add_handler(CommandHandler("start", handlers.cmd_start))
    app.add_handler(CommandHandler("subscribe", handlers.cmd_subscribe))
    app.add_handler(CommandHandler("unsubscribe", handlers.cmd_unsubscribe))
    app.add_handler(CommandHandler("now", handlers.cmd_now))
    return app


def main() -> None:
    """Run Telegram bot polling."""
    app = build_telegram_application()
    app.run_polling()


if __name__ == "__main__":
    main()
