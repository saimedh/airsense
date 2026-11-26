"""Deterministic health advice matrix by CPCB category and user profile."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from airsense.features.aqi import aqi_to_category

HealthProfile = Literal["general", "asthma", "child", "elderly", "runner", "pregnant"]

VALID_PROFILES: tuple[HealthProfile, ...] = (
    "general",
    "asthma",
    "child",
    "elderly",
    "runner",
    "pregnant",
)

ADVICE_DISCLAIMER = "Not medical advice. Consult a qualified clinician for personal symptoms."
ADVICE_SOURCES: tuple[str, ...] = (
    "CPCB National Air Quality Index (NAQI) Health Impact Guidelines",
    "WHO Global Air Quality Guidelines (2021)",
)

_ADVICE_MATRIX: dict[str, dict[HealthProfile, tuple[str, str, list[str]]]] = {
    "Good": {
        "general": (
            "Safe for all outdoor activities",
            "Air quality is clean with minimal health risk across Hyderabad.",
            [
                "Normal outdoor exercise and commuting are safe.",
                "Open windows for natural ventilation.",
            ],
        ),
        "asthma": (
            "Safe for outdoor activity",
            "Minimal particulate irritation expected today.",
            [
                "Proceed with normal outdoor plans.",
                "Keep rescue inhaler accessible as routine precaution.",
            ],
        ),
        "child": (
            "Safe for outdoor play",
            "Clean air supports full outdoor sports and school recess.",
            ["Unrestricted outdoor play and sports.", "Stay hydrated during warm afternoon hours."],
        ),
        "elderly": (
            "Safe for morning or evening walks",
            "Low PM2.5 burden poses minimal cardiopulmonary strain.",
            ["Enjoy regular outdoor walks.", "Maintain usual medication schedule."],
        ),
        "runner": (
            "Ideal conditions for running",
            "Low PM2.5 allows high-intensity interval or tempo training outdoors.",
            ["Full intensity outdoor runs are suitable.", "Prefer parks or low-traffic corridors."],
        ),
        "pregnant": (
            "Safe for light outdoor activity",
            "Clean ambient air carries minimal particulate exposure risk.",
            ["Normal outdoor walking is safe.", "Avoid idling near heavy traffic intersections."],
        ),
    },
    "Satisfactory": {
        "general": (
            "Generally safe outdoors",
            "Air quality is acceptable; minor discomfort only for unusually sensitive people.",
            [
                "Outdoor plans can proceed normally.",
                "Prefer morning or late-afternoon corridors away from arterial traffic.",
            ],
        ),
        "asthma": (
            "Proceed with mild caution",
            "Minor breathing discomfort is possible during prolonged heavy exertion.",
            ["Keep rescue inhaler nearby.", "Prefer lower-exertion routes away from dusty roads."],
        ),
        "child": (
            "Safe for regular outdoor play",
            "Acceptable air quality for school play and sports.",
            [
                "Normal outdoor play is fine.",
                "Watch for coughing in children with known airway sensitivity.",
            ],
        ),
        "elderly": (
            "Safe for moderate outdoor walks",
            "Minimal risk for most older adults.",
            [
                "Short-to-moderate walks are fine.",
                "Avoid busy roadside junctions during peak traffic.",
            ],
        ),
        "runner": (
            "Good for steady outdoor runs",
            "Acceptable PM2.5, though heavy roadside traffic can elevate local exposure.",
            [
                "Run in parks like KBR or Botanical Garden rather than main roads.",
                "Dial back intensity if throat feels dry.",
            ],
        ),
        "pregnant": (
            "Safe with traffic avoidance",
            "Overall low risk; minimize standing near diesel exhaust.",
            ["Walk in green or residential areas.", "Limit time along congested flyovers."],
        ),
    },
    "Moderate": {
        "general": (
            "Moderate exposure; shorten intense road-side workouts",
            "Prolonged exertion may cause mild breathing discomfort.",
            [
                "Choose shorter or lower-intensity outdoor workouts.",
                "Avoid main traffic arteries during rush hour.",
            ],
        ),
        "asthma": (
            "Limit prolonged outdoor exertion",
            "PM2.5 can trigger wheezing or chest tightness during sustained activity.",
            [
                "Shift workouts indoors or choose the cleanest forecast window.",
                "Carry reliever medication and consider an N95 mask in traffic.",
            ],
        ),
        "child": (
            "Reduce prolonged vigorous play",
            "Developing lungs absorb more air per kilogram during vigorous running.",
            [
                "Take breaks during outdoor sports.",
                "Move extended active play indoors if dust is visible.",
            ],
        ),
        "elderly": (
            "Prefer short, gentle indoor or green-zone walks",
            "Moderate PM2.5 increases cardiopulmonary workload for sensitive seniors.",
            [
                "Keep outdoor walks under 30 minutes.",
                "Monitor for shortness of breath or unusual fatigue.",
            ],
        ),
        "runner": (
            "Shift to low-intensity or indoor treadmill",
            "High ventilation rate during running increases inhaled PM2.5 dose.",
            [
                "Pick the lowest-AQI window from Best Time Outside.",
                "Keep runs easy (< 40 min) or train indoors.",
            ],
        ),
        "pregnant": (
            "Minimize prolonged outdoor exposure",
            "Elevated fine particulates warrant reducing sustained outdoor time.",
            [
                "Favor indoor light exercise.",
                "Use indoor air filtration or closed windows during peak evening haze.",
            ],
        ),
    },
    "Poor": {
        "general": (
            "Avoid prolonged outdoor exertion",
            "Breathing discomfort is likely on sustained outdoor exposure.",
            ["Move exercise indoors.", "Wear a well-fitted N95/KN95 mask during commutes."],
        ),
        "asthma": (
            "Stay indoors; high trigger risk",
            "Poor PM2.5 significantly elevates asthma flare-up risk.",
            [
                "Avoid outdoor exercise completely.",
                "Keep windows closed, use HEPA purifier if available, and keep inhaler ready.",
            ],
        ),
        "child": (
            "Move active play indoors",
            "Outdoor sports expose children to unhealthy fine particle concentrations.",
            [
                "Cancel vigorous outdoor sports.",
                "Ensure indoor ventilation is filtered during peak hours.",
            ],
        ),
        "elderly": (
            "Stay indoors and rest",
            "Elevated PM2.5 strains heart and lung function.",
            ["Postpone outdoor walks.", "Wear an N95 mask if essential travel is unavoidable."],
        ),
        "runner": (
            "Do NOT run outdoors today",
            "Deep mouth-breathing during runs delivers high PM2.5 loads deep into lungs.",
            [
                "Move training to an indoor treadmill or cross-train indoors.",
                "Wait until forecast drops below 100 AQI.",
            ],
        ),
        "pregnant": (
            "Stay indoors; mask for essential trips",
            "Fine particulates can cross respiratory barriers; avoid sustained exposure.",
            ["Exercise indoors only.", "Wear an N95 mask outdoors and run indoor air filtration."],
        ),
    },
    "Very Poor": {
        "general": (
            "Avoid outdoor physical activity",
            "High risk of respiratory irritation for all residents.",
            [
                "Remain indoors with windows sealed during peak hours.",
                "Use an N95 mask for any unavoidable outdoor transit.",
            ],
        ),
        "asthma": (
            "Strict indoor precaution",
            "Severe airway inflammation and bronchospasm risk.",
            [
                "Stay indoors continuously.",
                "Follow asthma action plan and seek clinical care if symptoms worsen.",
            ],
        ),
        "child": (
            "Keep children indoors",
            "Very Poor air harms developing respiratory systems.",
            ["Keep all play and PE classes indoors.", "Run indoor air purification if available."],
        ),
        "elderly": (
            "Strict indoor stay advised",
            "Significant cardiovascular and respiratory risk.",
            [
                "Avoid all non-essential outdoor exposure.",
                "Monitor blood pressure and breathing comfort.",
            ],
        ),
        "runner": (
            "Cancel outdoor running",
            "Hazardous inhaled particulate load at running ventilation rates.",
            ["Indoor recovery or mobility session only.", "Do not train outdoors."],
        ),
        "pregnant": (
            "Strict indoor precaution",
            "Minimize all outdoor air exposure.",
            ["Stay indoors with clean filtered air.", "Use an N95 mask if travel is unavoidable."],
        ),
    },
    "Severe": {
        "general": (
            "Health alert: stay indoors",
            "Severe air quality affects healthy people and seriously impacts sensitive groups.",
            [
                "Cancel all outdoor activities.",
                "Keep windows closed, run air purifiers, and wear a tight-fitting N95 outdoors.",
            ],
        ),
        "asthma": (
            "Emergency precaution: stay indoors",
            "Acute respiratory distress risk even at rest.",
            [
                "Remain indoors in filtered air.",
                "Keep emergency medications within reach and seek care at first sign of distress.",
            ],
        ),
        "child": (
            "Keep indoors; zero outdoor exposure",
            "Severe particulate pollution poses immediate respiratory risk.",
            [
                "Suspend outdoor school activities.",
                "Keep indoor spaces sealed from outdoor smoke/dust.",
            ],
        ),
        "elderly": (
            "Stay indoors; monitor health closely",
            "High acute cardiopulmonary stress.",
            [
                "Avoid stepping outdoors.",
                "Seek prompt medical care for chest discomfort or breathlessness.",
            ],
        ),
        "runner": (
            "Zero outdoor activity",
            "Severe health hazard during exertion.",
            ["Rest or light indoor stretching only.", "Wait for air quality recovery."],
        ),
        "pregnant": (
            "Stay indoors in filtered air",
            "Severe particulate pollution requires avoiding outdoor air.",
            [
                "Cancel outdoor errands where possible.",
                "Use N95 mask if stepping outside is unavoidable.",
            ],
        ),
    },
}


@dataclass(frozen=True)
class AdviceResult:
    """Deterministic health advice payload."""

    profile: HealthProfile
    aqi: int
    category: str
    color: str
    verdict: str
    summary: str
    actions: list[str]
    disclaimer: str
    sources: list[str]


def get_health_advice(profile: HealthProfile, aqi: int) -> AdviceResult:
    """Return deterministic CPCB/WHO-backed advice for a profile and CPCB AQI."""
    if profile not in VALID_PROFILES:
        raise ValueError(f"Unsupported profile '{profile}'. Expected one of {VALID_PROFILES}.")
    clamped_aqi = max(0, min(500, int(aqi)))
    category, color = aqi_to_category(clamped_aqi)
    verdict, summary, actions = _ADVICE_MATRIX[category][profile]
    return AdviceResult(
        profile=profile,
        aqi=clamped_aqi,
        category=category,
        color=color,
        verdict=verdict,
        summary=summary,
        actions=list(actions),
        disclaimer=ADVICE_DISCLAIMER,
        sources=list(ADVICE_SOURCES),
    )
