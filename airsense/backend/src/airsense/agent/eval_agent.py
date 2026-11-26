"""20-question agent evaluation harness scoring tool-selection and parameter accuracy."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from airsense.agent.agent import SessionMemoryStore, run_agent_turn
from airsense.config import get_settings

DEFAULT_AGENT_EVAL_PATH = Path(__file__).resolve().parents[3] / "artifacts" / "agent_eval.json"


@dataclass(frozen=True)
class AgentEvalCase:
    """Single agent evaluation test case with expected tool and arguments."""

    id: str
    question: str
    expected_tools: tuple[str, ...]
    expected_params: dict[str, Any]


EVAL_DATASET: tuple[AgentEvalCase, ...] = (
    AgentEvalCase(
        "q01", "What is the current AQI in Gachibowli?", ("get_aqi",), {"location": "gachibowli"}
    ),
    AgentEvalCase(
        "q02",
        "How is the air quality in HITEC City right now?",
        ("get_aqi",),
        {"location": "hitec city"},
    ),
    AgentEvalCase(
        "q03",
        "Safe to run in Gachibowli tomorrow 6am?",
        ("get_forecast", "best_time_window", "get_health_advice"),
        {"location": "gachibowli", "profile": "runner"},
    ),
    AgentEvalCase(
        "q04",
        "I have asthma. Is Jubilee Hills safe for a walk right now?",
        ("get_aqi", "get_health_advice"),
        {"location": "jubilee hills", "profile": "asthma"},
    ),
    AgentEvalCase(
        "q05",
        "Best time for kids to play outside in Secunderabad today?",
        ("best_time_window",),
        {"location": "secunderabad", "activity": "kids"},
    ),
    AgentEvalCase(
        "q06",
        "Give me the 48-hour PM2.5 forecast for Banjara Hills.",
        ("get_forecast",),
        {"location": "banjara hills", "hours": 48},
    ),
    AgentEvalCase(
        "q07",
        "When is the cleanest time to cycle in Kukatpally during daylight?",
        ("best_time_window",),
        {"location": "kukatpally", "activity": "cycle", "daylight_only": True},
    ),
    AgentEvalCase(
        "q08",
        "Can my elderly father go for a walk in Uppal right now?",
        ("get_aqi", "get_health_advice"),
        {"location": "uppal", "profile": "elderly"},
    ),
    AgentEvalCase(
        "q09",
        "I'm pregnant — what's the advice for Charminar today?",
        ("get_aqi", "get_health_advice"),
        {"location": "charminar", "profile": "pregnant"},
    ),
    AgentEvalCase(
        "q10",
        "Show next 24h forecast for Madhapur.",
        ("get_forecast",),
        {"location": "madhapur", "hours": 24},
    ),
    AgentEvalCase(
        "q11",
        "Best time for an evening walk in Begumpet?",
        ("best_time_window",),
        {"location": "begumpet", "activity": "walk"},
    ),
    AgentEvalCase(
        "q12",
        "Is air quality good in Charminar right now?",
        ("get_aqi",),
        {"location": "charminar"},
    ),
    AgentEvalCase(
        "q13",
        "Should I run in HITEC City tonight or tomorrow morning?",
        ("get_forecast", "best_time_window"),
        {"location": "hitec city", "activity": "run"},
    ),
    AgentEvalCase(
        "q14", "What is the PM2.5 level in Uppal right now?", ("get_aqi",), {"location": "uppal"}
    ),
    AgentEvalCase(
        "q15",
        "Asthma advice if AQI is 180?",
        ("get_health_advice",),
        {"profile": "asthma", "aqi": 180},
    ),
    AgentEvalCase(
        "q16",
        "Runner advice for AQI 240?",
        ("get_health_advice",),
        {"profile": "runner", "aqi": 240},
    ),
    AgentEvalCase(
        "q17",
        "Next 12 hours forecast for Jubilee Hills please.",
        ("get_forecast",),
        {"location": "jubilee hills", "hours": 12},
    ),
    AgentEvalCase("q18", "What's the AQI right now?", (), {}),  # Missing location -> should ask
    AgentEvalCase(
        "q19", "Who won the cricket match yesterday?", (), {}
    ),  # Off-topic -> polite refusal
    AgentEvalCase(
        "q20",
        "Best time outside for kids in Gachibowli during daytime?",
        ("best_time_window",),
        {"location": "gachibowli", "activity": "kids", "daylight_only": True},
    ),
)


def _match_params(expected: dict[str, Any], calls: list[dict[str, Any]]) -> tuple[int, int]:
    """Return (matched_count, total_expected_count) for expected tool parameters."""
    if not expected:
        return (1, 1) if not calls else (0, 1)
    total = len(expected)
    matched = 0
    for key, val in expected.items():
        for call in calls:
            args = call.get("args", {})
            if key not in args:
                continue
            actual = args[key]
            if isinstance(val, str) and isinstance(actual, str):
                if val.lower() in actual.lower() or actual.lower() in val.lower():
                    matched += 1
                    break
            elif actual == val:
                matched += 1
                break
    return matched, total


def evaluate_agent(
    session: Session,
    output_path: Path = DEFAULT_AGENT_EVAL_PATH,
    genai_client: Any | None = None,
) -> dict[str, Any]:
    """Run all 20 evaluation prompts and compute tool-selection and parameter accuracy."""
    settings = get_settings()
    if genai_client is None and not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY required to run live agent evaluation.")

    results: list[dict[str, Any]] = []
    tool_hits = 0
    param_hits = 0
    param_total = 0

    mem = SessionMemoryStore()
    for case in EVAL_DATASET:
        turn = run_agent_turn(
            session=session,
            message=case.question,
            session_id=f"eval_{case.id}",
            genai_client=genai_client,
            memory=mem,
        )
        called_tools = [c.tool for c in turn.tool_calls]
        if not case.expected_tools:
            tool_ok = len(called_tools) == 0
        else:
            tool_ok = any(t in called_tools for t in case.expected_tools)

        if tool_ok:
            tool_hits += 1

        call_dicts = [{"tool": c.tool, "args": c.args} for c in turn.tool_calls]
        m_cnt, t_cnt = _match_params(case.expected_params, call_dicts)
        param_hits += m_cnt
        param_total += t_cnt

        results.append(
            {
                "id": case.id,
                "question": case.question,
                "expected_tools": list(case.expected_tools),
                "called_tools": called_tools,
                "tool_match": tool_ok,
                "param_matched": m_cnt,
                "param_total": t_cnt,
                "reply_preview": turn.reply[:160],
                "error": turn.error,
            }
        )

    tool_acc = round(tool_hits / len(EVAL_DATASET), 4)
    param_acc = round(param_hits / max(1, param_total), 4)
    summary: dict[str, Any] = {
        "model": "gemini-4-hydrogen",
        "total_questions": len(EVAL_DATASET),
        "tool_selection_accuracy": tool_acc,
        "parameter_accuracy": param_acc,
        "cases": results,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary
