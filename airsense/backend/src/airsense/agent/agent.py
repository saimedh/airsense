"""AirSense tool-calling Gemini agent with session memory, guardrails, and SSE streaming."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections import deque
from collections.abc import AsyncGenerator
from dataclasses import dataclass, field
from typing import Any

from google import genai
from google.genai import types
from sqlalchemy.orm import Session

from airsense.agent.prompts import (
    AGENT_TIMEOUT_SECONDS,
    GEMINI_MODEL_NAME,
    MAX_SESSION_TURNS,
    MAX_TOOL_STEPS,
    SYSTEM_PROMPT,
)
from airsense.agent.tools import AgentToolkit
from airsense.config import get_settings

logger = logging.getLogger(__name__)


@dataclass
class ToolInvocationRecord:
    """Audit record for a single tool call executed by the agent."""

    tool: str
    args: dict[str, Any]
    as_of: str | None
    stale: bool
    duration_ms: int
    result: dict[str, Any]


@dataclass
class AgentTurnResult:
    """Complete non-streaming result from an AirSense agent turn."""

    reply: str
    tool_calls: list[ToolInvocationRecord] = field(default_factory=list)
    stale_warning: bool = False
    error: str | None = None


class SessionMemoryStore:
    """In-memory bounded session history keeping the last 10 user/assistant turns."""

    def __init__(self, max_turns: int = MAX_SESSION_TURNS) -> None:
        self._max_messages = max_turns * 2
        self._sessions: dict[str, deque[dict[str, str]]] = {}

    def get_history(self, session_id: str) -> list[dict[str, str]]:
        """Return list of {role, text} messages for session_id."""
        return list(self._sessions.get(session_id, ()))

    def append_turn(self, session_id: str, user_msg: str, assistant_msg: str) -> None:
        """Append one user+assistant turn, evicting oldest turns beyond limit."""
        buf = self._sessions.setdefault(session_id, deque(maxlen=self._max_messages))
        buf.append({"role": "user", "text": user_msg})
        buf.append({"role": "model", "text": assistant_msg})

    def clear(self, session_id: str | None = None) -> None:
        """Clear one or all sessions."""
        if session_id is None:
            self._sessions.clear()
        else:
            self._sessions.pop(session_id, None)


_memory_store = SessionMemoryStore()


def get_session_memory() -> SessionMemoryStore:
    """Return global bounded session memory store."""
    return _memory_store


def _build_tool_declarations() -> list[types.Tool]:
    """Build Gemini FunctionDeclarations matching AgentToolkit signatures."""
    decls = [
        types.FunctionDeclaration(
            name="get_aqi",
            description=(
                "Get current CPCB AQI, category, PM2.5/PM10/NO2/O3, and data timestamp "
                "for a Hyderabad locality."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "location": types.Schema(
                        type=types.Type.STRING,
                        description="Hyderabad locality name, e.g. Gachibowli, HITEC City.",
                    )
                },
                required=["location"],
            ),
        ),
        types.FunctionDeclaration(
            name="get_forecast",
            description="Get hourly PM2.5 and CPCB AQI forecast up to 48 hours for a locality.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "location": types.Schema(
                        type=types.Type.STRING,
                        description="Hyderabad locality name.",
                    ),
                    "hours": types.Schema(
                        type=types.Type.INTEGER,
                        description="Number of forecast hours (1 to 48, default 48).",
                    ),
                },
                required=["location"],
            ),
        ),
        types.FunctionDeclaration(
            name="get_health_advice",
            description="Get deterministic CPCB/WHO health advice for a profile and AQI value.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "profile": types.Schema(
                        type=types.Type.STRING,
                        description="One of: general, asthma, child, elderly, runner, pregnant.",
                    ),
                    "aqi": types.Schema(
                        type=types.Type.INTEGER,
                        description="Numeric CPCB AQI score (0-500).",
                    ),
                },
                required=["profile", "aqi"],
            ),
        ),
        types.FunctionDeclaration(
            name="best_time_window",
            description="Scan next 24h forecast and return top 3 cleanest outdoor windows.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "location": types.Schema(
                        type=types.Type.STRING,
                        description="Hyderabad locality name.",
                    ),
                    "activity": types.Schema(
                        type=types.Type.STRING,
                        description="One of: run, walk, kids, cycle.",
                    ),
                    "daylight_only": types.Schema(
                        type=types.Type.BOOLEAN,
                        description="If true, limit windows to 06:00-19:00 IST.",
                    ),
                },
                required=["location"],
            ),
        ),
    ]
    return [types.Tool(function_declarations=decls)]


def _create_genai_client(api_key: str) -> genai.Client:
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(headers={"User-Agent": "aistudio-build"}),
    )


def run_agent_turn(
    session: Session,
    message: str,
    session_id: str = "default",
    api_key: str | None = None,
    genai_client: Any | None = None,
    memory: SessionMemoryStore | None = None,
    timeout_s: float = AGENT_TIMEOUT_SECONDS,
) -> AgentTurnResult:
    """Execute one multi-step tool-calling agent turn synchronously with guardrails."""
    settings = get_settings()
    resolved_key = api_key if api_key is not None else settings.gemini_api_key
    if genai_client is None and not resolved_key:
        return AgentTurnResult(
            reply=(
                "Gemini chat assistant is unavailable because GEMINI_API_KEY is not configured. "
                "You can still inspect live AQI, 48h forecasts, and best-time windows directly."
            ),
            error="missing_gemini_api_key",
        )

    client = genai_client or _create_genai_client(str(resolved_key))
    toolkit = AgentToolkit(session)
    callables = toolkit.as_callables()
    mem = memory or _memory_store

    contents: list[types.Content] = []
    for past in mem.get_history(session_id):
        contents.append(
            types.Content(
                role=past["role"],
                parts=[types.Part.from_text(text=past["text"])],
            )
        )
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=message)]))

    tools = _build_tool_declarations()
    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_PROMPT,
        tools=tools,
    )

    recorded_calls: list[ToolInvocationRecord] = []
    stale_warning = False
    started = time.monotonic()

    try:
        for _step in range(MAX_TOOL_STEPS):
            if (time.monotonic() - started) > timeout_s:
                return AgentTurnResult(
                    reply="Request timed out while querying air quality tools. Please retry.",
                    tool_calls=recorded_calls,
                    stale_warning=stale_warning,
                    error="timeout",
                )

            response = client.models.generate_content(
                model=GEMINI_MODEL_NAME,
                contents=contents,
                config=config,
            )

            candidates = getattr(response, "candidates", None)
            candidate_content = candidates[0].content if candidates else None
            function_calls = getattr(response, "function_calls", None) or []

            if not function_calls:
                text = (getattr(response, "text", None) or "").strip()
                if not text:
                    text = "I could not generate a response from the air quality tools."
                if (
                    stale_warning
                    and "stale" not in text.lower()
                    and "older than" not in text.lower()
                ):
                    text = (
                        "Note: Underlying station readings are over 3 hours old (stale data). "
                        + text
                    )
                mem.append_turn(session_id, message, text)
                return AgentTurnResult(
                    reply=text,
                    tool_calls=recorded_calls,
                    stale_warning=stale_warning,
                )

            if candidate_content is not None:
                contents.append(candidate_content)

            response_parts: list[types.Part] = []
            for fc in function_calls:
                fn_name = str(fc.name)
                fn_args = dict(fc.args or {})
                t0 = time.monotonic()
                fn = callables.get(fn_name)
                if fn is None:
                    tool_out: dict[str, Any] = {"error": f"Unknown tool '{fn_name}'"}
                else:
                    try:
                        tool_out = fn(**fn_args)
                    except TypeError as exc:
                        tool_out = {"error": f"Invalid arguments for {fn_name}: {exc}"}
                elapsed_ms = int((time.monotonic() - t0) * 1000)

                is_stale = bool(tool_out.get("stale", False))
                if is_stale:
                    stale_warning = True
                as_of_val = tool_out.get("as_of")
                logger.info(
                    "Agent tool_call=%s args=%s as_of=%s stale=%s duration_ms=%d",
                    fn_name,
                    fn_args,
                    as_of_val,
                    is_stale,
                    elapsed_ms,
                )
                recorded_calls.append(
                    ToolInvocationRecord(
                        tool=fn_name,
                        args=fn_args,
                        as_of=str(as_of_val) if as_of_val is not None else None,
                        stale=is_stale,
                        duration_ms=elapsed_ms,
                        result=tool_out,
                    )
                )
                response_parts.append(
                    types.Part.from_function_response(name=fn_name, response=tool_out)
                )

            contents.append(types.Content(role="user", parts=response_parts))

        return AgentTurnResult(
            reply=(
                "Reached the maximum tool-call limit (5 steps) while gathering air quality data. "
                "Please ask a narrower question for a specific Hyderabad locality."
            ),
            tool_calls=recorded_calls,
            stale_warning=stale_warning,
            error="max_tool_steps_exceeded",
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("Gemini agent execution failed: %s", exc)
        return AgentTurnResult(
            reply=(
                "AirSense assistant encountered an upstream model error and could not complete "
                "your request. Please check the live dashboard or try again shortly."
            ),
            tool_calls=recorded_calls,
            stale_warning=stale_warning,
            error=str(exc),
        )


async def stream_agent_turn_sse(
    session: Session,
    message: str,
    session_id: str = "default",
) -> AsyncGenerator[str, None]:
    """Run agent turn with 20s timeout and emit structured SSE events."""
    try:
        result = await asyncio.wait_for(
            asyncio.to_thread(
                run_agent_turn,
                session=session,
                message=message,
                session_id=session_id,
            ),
            timeout=AGENT_TIMEOUT_SECONDS,
        )
    except TimeoutError:
        err_payload = json.dumps({"error": "Agent request exceeded 20s timeout."})
        yield f"event: error\ndata: {err_payload}\n\n"
        return

    for tc in result.tool_calls:
        summary_data: dict[str, Any] = {
            "tool": tc.tool,
            "args": tc.args,
            "as_of": tc.as_of,
            "stale": tc.stale,
            "duration_ms": tc.duration_ms,
        }
        if tc.tool == "get_forecast" and "points" in tc.result:
            summary_data["chart_points"] = tc.result["points"][:24]
            summary_data["locality"] = tc.result.get("locality")
        yield f"event: tool_call\ndata: {json.dumps(summary_data)}\n\n"

    if result.stale_warning:
        warn_payload = json.dumps(
            {"stale": True, "message": "Station data is older than 3 hours."}
        )
        yield f"event: warning\ndata: {warn_payload}\n\n"

    if result.error:
        err_payload = json.dumps({"error": result.error, "message": result.reply})
        yield f"event: error\ndata: {err_payload}\n\n"

    # Stream response text cleanly in word chunks for responsive SSE UX
    words = result.reply.split(" ")
    for i in range(0, len(words), 6):
        chunk = " ".join(words[i : i + 6])
        if i + 6 < len(words):
            chunk += " "
        yield f"event: token\ndata: {json.dumps({'text': chunk})}\n\n"
        await asyncio.sleep(0.01)

    done_payload = json.dumps({"reply": result.reply, "stale": result.stale_warning})
    yield f"event: done\ndata: {done_payload}\n\n"
