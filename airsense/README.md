# AirSense — Hyderabad Urban Air Quality Assistant

AirSense predicts 48-hour PM2.5 concentrations and CPCB AQI across Hyderabad localities, pairs forecasts with personalized health guidance, and answers natural-language queries through a tool-grounded Gemini assistant and Telegram alerts.

## Data Sources & Ground Truth Strategy

1. **OpenAQ v3 (`/v3/locations`, `/v3/sensors/{id}/hours`)** — Ground-truth station measurements (`pm25`, `pm10`, `no2`, `o3`) queried with `X-API-Key`.
2. **Open-Meteo Air Quality API** — Gridded hourly `pm2_5`, `pm10`, `nitrogen_dioxide`, `ozone`, and `us_aqi` (no API key required). Used as model features and historical fallback.
3. **Open-Meteo Weather Forecast & Archive APIs** — Hourly `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `wind_direction_10m`, `surface_pressure`, and `precipitation`.

### Station Truth vs. Open-Meteo Fallback (Day-1 Check)
- Ground-truth station readings are preferred as training/evaluation labels.
- `python -m airsense.ingest.backfill --mode check` counts usable Hyderabad OpenAQ stations (must have valid coordinates, a `pm25` sensor, and recent readings within 30 days).
- **Important Fallback Flag**: If `< 3` usable OpenAQ stations are available (or `OPENAQ_API_KEY` is unset), AirSense automatically falls back to Open-Meteo Air Quality historical series as proxy labels (`source="openmeteo_proxy"`) across the 8 Hyderabad localities (`Gachibowli`, `HITEC City`, `Jubilee Hills`, `Secunderabad`, `Banjara Hills`, `Kukatpally`, `Uppal`, `Charminar`).

## Database Schema (Phase 1)

- `stations(id, name, lat, lon, source)`
- `readings(station_id, ts_utc, pm25, pm10, no2, o3)` — `PK(station_id, ts_utc)`
- `weather(lat, lon, ts_utc, temp, rh, wind_spd, wind_dir, pressure, precip)` — `PK(lat, lon, ts_utc)`
- `forecasts(station_id, issued_at, target_ts, horizon_h, pm25_pred, model_ver)`
- `subscriptions(id, chat_id, locality, threshold, last_alert_at, active, created_at)`

## Data Quality Rules (`airsense.ingest.quality`)
1. Drop negative pollutant values (`< 0`) to `NaN`.
2. Drop implausible `PM2.5 > 1000 µg/m³` spikes to `NaN`.
3. Reindex to a regular 1-hour UTC grid and drop stuck-sensor runs (`>= 12` consecutive identical hourly values) to `NaN`.
4. Forward-fill gaps up to `3` hours; gaps `>= 4` hours remain `NaN`.
5. Log exact dropped/filled counts per rule.

## Assumptions (Phase 1)
- `OPENAQ_API_KEY` is optional in local development; without it, Day-1 check routes labels to `openmeteo_proxy`.
- Station IDs are namespaced (`openaq:<id>`, `openmeteo:<slug>`) to prevent primary key collisions.
- Weather coordinates are rounded to 4 decimal places for deterministic `(lat, lon, ts_utc)` upserts in both SQLite and PostgreSQL.

## Local Setup & Verification (Phase 1)

```bash
cd airsense/backend
uv venv && source .venv/bin/activate
uv pip install -e ".[dev]"

# Apply migrations (SQLite default)
alembic upgrade head

# Run Day-1 station check
python -m airsense.ingest.backfill --mode check

# Run quality & schema tests
ruff check .
mypy src tests
pytest -v --cov=airsense
```
