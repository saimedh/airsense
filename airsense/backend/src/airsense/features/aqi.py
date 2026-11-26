"""CPCB India PM2.5 sub-index calculator, categories, and colors."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class CPCBBracket:
    """Single CPCB PM2.5 concentration-to-AQI bracket."""

    conc_low: float
    conc_high: float
    aqi_low: int
    aqi_high: int
    category: str
    color: str
    min_category_aqi: int


CPCB_PM25_BRACKETS: tuple[CPCBBracket, ...] = (
    CPCBBracket(0.0, 30.0, 0, 50, "Good", "#009865", 0),
    CPCBBracket(30.0, 60.0, 50, 100, "Satisfactory", "#98CB4F", 51),
    CPCBBracket(60.0, 90.0, 100, 200, "Moderate", "#FFDE33", 101),
    CPCBBracket(90.0, 120.0, 200, 300, "Poor", "#FF9933", 201),
    CPCBBracket(120.0, 250.0, 300, 400, "Very Poor", "#CC0033", 301),
    CPCBBracket(250.0, 500.0, 400, 500, "Severe", "#7E0023", 401),
)


@dataclass(frozen=True)
class AQIResult:
    """Computed CPCB AQI value, category name, and official color hex."""

    aqi: int
    category: str
    color: str
    pm25: float


def pm25_to_cpcb_aqi(pm25: float) -> AQIResult:
    """Compute CPCB PM2.5 sub-index, category, and hex color.

    Breakpoints (conc ug/m3 -> AQI):
      0-30 -> 0-50 (Good, #009865)
      31-60 -> 51-100 (Satisfactory, #98CB4F)
      61-90 -> 101-200 (Moderate, #FFDE33)
      91-120 -> 201-300 (Poor, #FF9933)
      121-250 -> 301-400 (Very Poor, #CC0033)
      251-500 -> 401-500 (Severe, #7E0023)
    """
    if pm25 < 0:
        raise ValueError("PM2.5 concentration cannot be negative.")

    if pm25 == 0:
        b0 = CPCB_PM25_BRACKETS[0]
        return AQIResult(aqi=0, category=b0.category, color=b0.color, pm25=0.0)

    if pm25 >= 500.0:
        b_last = CPCB_PM25_BRACKETS[-1]
        return AQIResult(aqi=500, category=b_last.category, color=b_last.color, pm25=pm25)

    for bracket in CPCB_PM25_BRACKETS:
        if pm25 <= bracket.conc_high:
            slope = (bracket.aqi_high - bracket.aqi_low) / (bracket.conc_high - bracket.conc_low)
            raw = slope * (pm25 - bracket.conc_low) + bracket.aqi_low
            aqi_val = max(bracket.min_category_aqi, min(bracket.aqi_high, round(raw)))
            return AQIResult(
                aqi=int(aqi_val),
                category=bracket.category,
                color=bracket.color,
                pm25=pm25,
            )

    b_last = CPCB_PM25_BRACKETS[-1]
    return AQIResult(aqi=500, category=b_last.category, color=b_last.color, pm25=pm25)


def aqi_to_category(aqi: int) -> tuple[str, str]:
    """Map an integer CPCB AQI score to (category, hex_color)."""
    if aqi <= 50:
        return ("Good", "#009865")
    if aqi <= 100:
        return ("Satisfactory", "#98CB4F")
    if aqi <= 200:
        return ("Moderate", "#FFDE33")
    if aqi <= 300:
        return ("Poor", "#FF9933")
    if aqi <= 400:
        return ("Very Poor", "#CC0033")
    return ("Severe", "#7E0023")
