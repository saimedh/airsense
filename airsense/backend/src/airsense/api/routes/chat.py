"""SSE streaming chat route backed by the Gemini tool-calling agent."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from airsense.agent.agent import stream_agent_turn_sse
from airsense.api.deps import enforce_rate_limit, get_db
from airsense.api.schemas import ChatRequest

router = APIRouter(dependencies=[Depends(enforce_rate_limit)])


@router.post("/chat")
async def chat_sse(
    payload: ChatRequest,
    db: Annotated[Session, Depends(get_db)],
) -> StreamingResponse:
    """Stream AirSense agent tool-calls, warnings, and response tokens over SSE."""
    return StreamingResponse(
        stream_agent_turn_sse(
            session=db,
            message=payload.message,
            session_id=payload.session_id,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
