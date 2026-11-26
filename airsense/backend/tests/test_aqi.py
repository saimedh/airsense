"""Unit tests for CPCB PM2.5 AQI breakpoints, categories, and colors."""

from __future__ import annotations

import pytest

from airsense.features.aqi import aqi_to_category, pm25_to_cpcb_aqi


@pytest.mark.parametrize(
    ("pm25", "expected_aqi", "expected_cat", "expected_color"),
    [
        (0.0, 0, "Good", "#009865"),
        (30.0, 50, "Good", "#009865"),
        (30.1, 51, "Satisfactory", "#98CB4F"),
        (31.0, 52, "Satisfactory", "#98CB4F"),
        (60.0, 100, "Satisfactory", "#98CB4F"),
        (60.1, 101, "Moderate", "#FFDE33"),
        (90.0, 200, "Moderate", "#FFDE33"),
        (90.1, 201, "Poor", "#FF9933"),
        (120.0, 300, "Poor", "#FF9933"),
        (120.1, 301, "Very Poor", "#CC0033"),
        (250.0, 400, "Very Poor", "#CC0033"),
        (250.1, 401, "Severe", "#7E0023"),
        (500.0, 500, "Severe", "#7E0023"),
        (650.0, 500, "Severe", "#7E0023"),
    ],
)
def test_cpcb_pm25_breakpoints_and_edges(
    pm25: float,
    expected_aqi: int,
    expected_cat: str,
    expected_color: str,
) -> None:
    """Verify CPCB PM2.5 sub-index edges, categories, and colors."""
    res = pm25_to_cpcb_aqi(pm25)
    assert res.aqi == expected_aqi
    assert res.category == expected_cat
    assert res.color == expected_color
    cat, color = aqi_to_category(res.aqi)
    assert cat == expected_cat
    assert color == expected_color


def test_cpcb_rejects_negative_pm25() -> None:
    """Negative PM2.5 must raise ValueError."""
    with pytest.raises(ValueError):
        pm25_to_cpcb_aqi(-0.1)
