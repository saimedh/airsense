"""Unit tests for Phase 5 agent guardrails, eval harness, and Phase 7 alerts."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pandas as pd
from sqlalchemy.orm import Session

from airsense.agent.agent import SessionMemoryStore, run_agent_turn
from airsense.agent.eval_agent import EVAL_DATASET, evaluate_agent
from airsense.alerts.bot import AirSenseBotHandlers
from airsense.alerts.notifier import run_hourly_notifier
from airsense.db import create_session_factory
from airsense.ingest.store import StationRow, upsert_readings, upsert_stations
from airsense.models_db import Subscription


def _seed_station(db_session: Session, hours_ago: int = 0) -> None:
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0) - timedelta(hours=hours_ago)
    upsert_stations(
        db_session,
        [
            StationRow(
                id="openmeteo:gachibowli",
                name="Gachibowli",
                lat=17.4401,
                lon=78.3489,
                source="openmeteo_proxy",
            )
        ],
    )
    upsert_readings(
        db_session,
        pd.DataFrame(
            {
                "station_id": ["openmeteo:gachibowli"],
                "ts_utc": [now],
                "pm25": [110.0],
                "pm10": [150.0],
                "no2": [30.0],
                "o3": [40.0],
            }
        ),
    )


class _MockGenAIClient:
    """Deterministic fake Gemini client simulating function calling."""

    def __init__(self, loop_forever: bool = False) -> None:
        self.loop_forever = loop_forever
        self.models = self

    def generate_content(self, **kwargs: Any) -> Any:
        contents = kwargs["contents"]
        # Determine last user message
        last = contents[-1]
        has_fn_resp = any(getattr(p, "function_response", None) is not None for p in last.parts)

        if self.loop_forever:
            fc = SimpleNamespace(name="get_aqi", args={"location": "Gachibowli"})
            return SimpleNamespace(
                function_calls=[fc],
                candidates=[SimpleNamespace(content=last)],
                text="",
            )

        if not has_fn_resp:
            q = (last.parts[0].text or "").lower()
            if "cricket" in q:
                return SimpleNamespace(
                    function_calls=[],
                    candidates=[],
                    text="I only assist with Hyderabad air quality and outdoor health advice.",
                )
            if "what's the aqi right now" in q:
                return SimpleNamespace(
                    function_calls=[],
                    candidates=[],
                    text="Which Hyderabad locality would you like me to check?",
                )
            fc = self._pick_fc(q)
            return SimpleNamespace(
                function_calls=[fc],
                candidates=[SimpleNamespace(content=last)],
                text="",
            )

        return SimpleNamespace(
            function_calls=[],
            candidates=[],
            text="Verdict: Caution outdoors. Current data checked via tools.",
        )

    @staticmethod
    def _pick_fc(q: str) -> Any:
        loc = "Gachibowli"
        for candidate in (
            "hitec city",
            "jubilee hills",
            "secunderabad",
            "banjara hills",
            "kukatpally",
            "uppal",
            "charminar",
            "madhapur",
            "begumpet",
            "gachibowli",
        ):
            if candidate in q:
                loc = candidate.title()
                break

        if "aqi is 180" in q:
            return SimpleNamespace(name="get_health_advice", args={"profile": "asthma", "aqi": 180})
        if "aqi 240" in q:
            return SimpleNamespace(name="get_health_advice", args={"profile": "runner", "aqi": 240})
        if "best time" in q or "cleanest time" in q or "run in hitec" in q:
            act = (
                "kids"
                if "kids" in q
                else ("cycle" if "cycle" in q else ("walk" if "walk" in q else "run"))
            )
            daylight = "daylight" in q or "daytime" in q
            return SimpleNamespace(
                name="best_time_window",
                args={"location": loc, "activity": act, "daylight_only": daylight},
            )
        if "forecast" in q or "tomorrow 6am" in q:
            hrs = 12 if "12" in q else (24 if "24" in q else 48)
            return SimpleNamespace(name="get_forecast", args={"location": loc, "hours": hrs})
        if "asthma" in q or "elderly" in q or "pregnant" in q:
            prof = "asthma" if "asthma" in q else ("elderly" if "elderly" in q else "pregnant")
            return SimpleNamespace(name="get_health_advice", args={"profile": prof, "aqi": 150})
        return SimpleNamespace(name="get_aqi", args={"location": loc})


def test_agent_loop_cap_stale_warning_and_eval_harness(db_session: Session, tmp_path: Path) -> None:
    """Verify 5-step tool cap, stale warning (>3h), session memory, and 20-Q eval harness."""
    _seed_station(db_session, hours_ago=6)

    # 1. Stale warning check
    res = run_agent_turn(
        session=db_session,
        message="What is the AQI in Gachibowli?",
        session_id="s1",
        genai_client=_MockGenAIClient(),
        memory=SessionMemoryStore(),
    )
    assert res.stale_warning is True
    assert "stale" in res.reply.lower() or "3 hours" in res.reply.lower()
    assert len(res.tool_calls) == 1

    # 2. Loop cap at 5 steps
    capped = run_agent_turn(
        session=db_session,
        message="AQI in Gachibowli?",
        session_id="s2",
        genai_client=_MockGenAIClient(loop_forever=True),
        memory=SessionMemoryStore(),
    )
    assert capped.error == "max_tool_steps_exceeded"
    assert len(capped.tool_calls) == 5

    # 3. 20-question eval harness
    eval_path = tmp_path / "agent_eval.json"
    summary = evaluate_agent(db_session, output_path=eval_path, genai_client=_MockGenAIClient())
    assert len(EVAL_DATASET) == 20
    assert summary["total_questions"] == 20
    assert summary["tool_selection_accuracy"] >= 0.9
    assert eval_path.exists()


class _FakeSender:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []

    async def send_message(self, chat_id: str, text: str) -> object:
        self.sent.append((chat_id, text))
        return {"ok": True}


class _FakeReplyMessage:
    def __init__(self) -> None:
        self.replies: list[str] = []

    async def reply_text(self, text: str) -> None:
        self.replies.append(text)


def test_telegram_bot_and_hourly_notifier_cooldown(db_session: Session) -> None:
    """Verify Telegram /subscribe, /now, /unsubscribe and 12h notifier cooldown."""
    _seed_station(db_session, hours_ago=0)
    assert db_session.bind is not None
    factory = create_session_factory(db_session.bind)  # type: ignore[arg-type]
    handlers = AirSenseBotHandlers(factory)

    async def _run_bot_flow() -> None:
        msg = _FakeReplyMessage()
        upd: Any = SimpleNamespace(
            effective_message=msg,
            effective_chat=SimpleNamespace(id=777111),
        )
        ctx: Any = SimpleNamespace(args=[])
        ctx_sub: Any = SimpleNamespace(args=["Gachibowli", "150"])
        ctx_now: Any = SimpleNamespace(args=["Gachibowli"])
        await handlers.cmd_start(upd, ctx)
        await handlers.cmd_subscribe(upd, ctx_sub)
        await handlers.cmd_now(upd, ctx_now)
        assert "Subscribed to Gachibowli" in msg.replies[1]
        assert "AQI" in msg.replies[2]

    asyncio.run(_run_bot_flow())

    # Notifier should send alert because pm25=110 -> AQI=267 > 150
    sender = _FakeSender()
    now = datetime.now(UTC)
    res1 = asyncio.run(run_hourly_notifier(db_session, sender, now=now))
    assert res1.sent == 1
    assert len(sender.sent) == 1
    assert "Gachibowli" in sender.sent[0][1]

    # Second run within 12h must skip via cooldown
    res2 = asyncio.run(run_hourly_notifier(db_session, sender, now=now + timedelta(hours=4)))
    assert res2.sent == 0
    assert res2.skipped_cooldown == 1

    # Unsubscribe pauses active subscription
    sub = db_session.query(Subscription).first()
    assert sub is not None and sub.active is True

    async def _unsub() -> None:
        msg = _FakeReplyMessage()
        upd: Any = SimpleNamespace(
            effective_message=msg,
            effective_chat=SimpleNamespace(id=777111),
        )
        ctx_unsub: Any = SimpleNamespace(args=[])
        await handlers.cmd_unsubscribe(upd, ctx_unsub)

    asyncio.run(_unsub())
    db_session.refresh(sub)
    assert sub.active is False
