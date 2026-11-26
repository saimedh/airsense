"""Historical backfill (12-24 months), Day-1 station check, and hourly incremental ingest."""

from __future__ import annotations

import argparse
import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import pandas as pd
from sqlalchemy.orm import Session

from airsense.config import Settings, get_settings
from airsense.db import create_db_engine, create_session_factory
from airsense.ingest.openaq import OpenAQClient, OpenAQLocation
from airsense.ingest.openmeteo import OpenMeteoClient
from airsense.ingest.quality import clean_station_readings
from airsense.ingest.store import StationRow, upsert_readings, upsert_stations, upsert_weather

logger = logging.getLogger(__name__)

HYDERABAD_LOCALITIES: dict[str, tuple[str, float, float]] = {
    "gachibowli": ("Gachibowli", 17.4401, 78.3489),
    "hitec_city": ("HITEC City", 17.4435, 78.3772),
    "jubilee_hills": ("Jubilee Hills", 17.4326, 78.4071),
    "secunderabad": ("Secunderabad", 17.4399, 78.4983),
    "banjara_hills": ("Banjara Hills", 17.4156, 78.4347),
    "kukatpally": ("Kukatpally", 17.4948, 78.3996),
    "uppal": ("Uppal", 17.4058, 78.5591),
    "charminar": ("Charminar", 17.3616, 78.4747),
}

MIN_USABLE_OPENAQ_STATIONS = 3


@dataclass(frozen=True)
class Day1CheckResult:
    """Outcome of the Day-1 check on Hyderabad OpenAQ ground stations."""

    usable_locations: list[OpenAQLocation]
    total_found: int
    using_proxy_labels: bool
    reason: str


@dataclass(frozen=True)
class IngestSummary:
    """Summary counts from an ingest or backfill execution."""

    stations_upserted: int
    readings_upserted: int
    weather_upserted: int
    using_proxy_labels: bool
    day1_reason: str


def _is_usable_location(loc: OpenAQLocation, now: datetime) -> bool:
    if loc.coordinates.latitude is None or loc.coordinates.longitude is None:
        return False
    has_pm25 = any(s.parameter.name.lower() == "pm25" for s in loc.sensors)
    if not has_pm25:
        return False
    if loc.datetimeLast is not None:
        last_utc = loc.datetimeLast.utc.astimezone(UTC)
        if (now - last_utc) > timedelta(days=30):
            return False
    return True


def run_day1_check(
    settings: Settings,
    openaq_client: OpenAQClient | None = None,
    now: datetime | None = None,
) -> Day1CheckResult:
    """Count usable Hyderabad OpenAQ stations; fall back to Open-Meteo proxy if < 3."""
    ref_now = now or datetime.now(UTC)
    if not settings.openaq_api_key and openaq_client is None:
        reason = "OPENAQ_API_KEY missing; using Open-Meteo history as proxy label."
        logger.warning(reason)
        return Day1CheckResult(
            usable_locations=[],
            total_found=0,
            using_proxy_labels=True,
            reason=reason,
        )

    owns_client = openaq_client is None
    client = openaq_client or OpenAQClient(api_key=settings.openaq_api_key or "")
    try:
        locations = client.list_hyderabad_locations(
            lat=settings.hyderabad_lat,
            lon=settings.hyderabad_lon,
            radius_m=settings.openaq_radius_m,
        )
    finally:
        if owns_client:
            client.close()

    usable = [loc for loc in locations if _is_usable_location(loc, ref_now)]
    using_proxy = len(usable) < MIN_USABLE_OPENAQ_STATIONS
    if using_proxy:
        reason = (
            f"Found {len(usable)} usable OpenAQ stations (< {MIN_USABLE_OPENAQ_STATIONS}); "
            "using Open-Meteo history as proxy label."
        )
        logger.warning(reason)
    else:
        reason = f"Found {len(usable)} usable OpenAQ stations in Hyderabad."
        logger.info(reason)

    return Day1CheckResult(
        usable_locations=usable,
        total_found=len(locations),
        using_proxy_labels=using_proxy,
        reason=reason,
    )


def _date_chunks(start: date, end: date, chunk_days: int = 90) -> list[tuple[date, date]]:
    chunks: list[tuple[date, date]] = []
    cursor = start
    while cursor <= end:
        chunk_end = min(cursor + timedelta(days=chunk_days - 1), end)
        chunks.append((cursor, chunk_end))
        cursor = chunk_end + timedelta(days=1)
    return chunks


def _proxy_station_rows() -> list[StationRow]:
    return [
        StationRow(
            id=f"openmeteo:{slug}",
            name=f"{name} (Open-Meteo Proxy)",
            lat=lat,
            lon=lon,
            source="openmeteo_proxy",
        )
        for slug, (name, lat, lon) in HYDERABAD_LOCALITIES.items()
    ]


def backfill_history(
    session: Session,
    settings: Settings,
    openmeteo_client: OpenMeteoClient,
    openaq_client: OpenAQClient | None = None,
    months: int = 18,
    days_override: int | None = None,
    now: datetime | None = None,
) -> IngestSummary:
    """Backfill 12-24 months of station readings and weather into the database."""
    if days_override is None and not (12 <= months <= 24):
        raise ValueError("Backfill months must be between 12 and 24.")

    ref_now = (now or datetime.now(UTC)).astimezone(UTC)
    total_days = days_override if days_override is not None else months * 30
    start_dt = ref_now - timedelta(days=total_days)
    end_dt = ref_now
    start_d = start_dt.date()
    end_d = end_dt.date()

    day1 = run_day1_check(settings=settings, openaq_client=openaq_client, now=ref_now)
    stations_count = 0
    readings_count = 0
    weather_count = 0

    proxy_stations = _proxy_station_rows()
    stations_count += upsert_stations(session, proxy_stations)

    # Fetch ground-truth OpenAQ readings when >= 3 usable stations exist.
    if not day1.using_proxy_labels and openaq_client is not None:
        oaq_rows = [
            StationRow(
                id=f"openaq:{loc.id}",
                name=loc.name or loc.locality or f"OpenAQ {loc.id}",
                lat=float(loc.coordinates.latitude or settings.hyderabad_lat),
                lon=float(loc.coordinates.longitude or settings.hyderabad_lon),
                source="openaq",
            )
            for loc in day1.usable_locations
        ]
        stations_count += upsert_stations(session, oaq_rows)

        for loc in day1.usable_locations:
            raw_parts: list[pd.DataFrame] = []
            for c_start, c_end in _date_chunks(start_d, end_d, chunk_days=30):
                c_from = datetime(c_start.year, c_start.month, c_start.day, tzinfo=UTC)
                c_to = datetime(c_end.year, c_end.month, c_end.day, 23, 59, tzinfo=UTC)
                part = openaq_client.fetch_location_readings(loc, c_from, c_to)
                if not part.empty:
                    raw_parts.append(part)
            if raw_parts:
                raw_df = pd.concat(raw_parts, ignore_index=True)
                cleaned_df, _ = clean_station_readings(raw_df, station_id=f"openaq:{loc.id}")
                readings_count += upsert_readings(session, cleaned_df)

    # Always fetch Open-Meteo AQ (fallback/proxy + feature parity) and Weather Archive per locality.
    archive_cutoff = end_d - timedelta(days=5)
    for st in proxy_stations:
        aq_parts: list[pd.DataFrame] = []
        for c_start, c_end in _date_chunks(start_d, end_d, chunk_days=90):
            aq_part = openmeteo_client.fetch_air_quality(
                lat=st.lat,
                lon=st.lon,
                station_id=st.id,
                start_date=c_start,
                end_date=c_end,
            )
            if not aq_part.empty:
                aq_parts.append(aq_part)
        if aq_parts:
            raw_aq = pd.concat(aq_parts, ignore_index=True)
            raw_aq = raw_aq[raw_aq["ts_utc"] <= ref_now].copy()
            if not raw_aq.empty:
                cleaned_aq, _ = clean_station_readings(raw_aq, station_id=st.id)
                readings_count += upsert_readings(session, cleaned_aq)

        weather_parts: list[pd.DataFrame] = []
        if start_d <= archive_cutoff:
            for c_start, c_end in _date_chunks(start_d, archive_cutoff, chunk_days=90):
                w_part = openmeteo_client.fetch_weather(
                    lat=st.lat,
                    lon=st.lon,
                    start_date=c_start,
                    end_date=c_end,
                    use_archive=True,
                )
                if not w_part.empty:
                    weather_parts.append(w_part)
        recent_start = max(start_d, archive_cutoff + timedelta(days=1))
        if recent_start <= end_d:
            w_recent = openmeteo_client.fetch_weather(
                lat=st.lat,
                lon=st.lon,
                start_date=recent_start,
                end_date=end_d,
                use_archive=False,
            )
            if not w_recent.empty:
                weather_parts.append(w_recent)

        if weather_parts:
            weather_df = pd.concat(weather_parts, ignore_index=True)
            weather_count += upsert_weather(session, weather_df)

    return IngestSummary(
        stations_upserted=stations_count,
        readings_upserted=readings_count,
        weather_upserted=weather_count,
        using_proxy_labels=day1.using_proxy_labels,
        day1_reason=day1.reason,
    )


def ingest_hourly(
    session: Session,
    settings: Settings,
    openmeteo_client: OpenMeteoClient,
    openaq_client: OpenAQClient | None = None,
    past_days: int = 2,
    forecast_days: int = 3,
    now: datetime | None = None,
) -> IngestSummary:
    """Run incremental hourly ingest of recent readings and weather forecasts."""
    ref_now = (now or datetime.now(UTC)).astimezone(UTC)
    day1 = run_day1_check(settings=settings, openaq_client=openaq_client, now=ref_now)

    proxy_stations = _proxy_station_rows()
    stations_count = upsert_stations(session, proxy_stations)
    readings_count = 0
    weather_count = 0

    if not day1.using_proxy_labels and openaq_client is not None:
        oaq_rows = [
            StationRow(
                id=f"openaq:{loc.id}",
                name=loc.name or loc.locality or f"OpenAQ {loc.id}",
                lat=float(loc.coordinates.latitude or settings.hyderabad_lat),
                lon=float(loc.coordinates.longitude or settings.hyderabad_lon),
                source="openaq",
            )
            for loc in day1.usable_locations
        ]
        stations_count += upsert_stations(session, oaq_rows)
        dt_from = ref_now - timedelta(days=past_days)
        for loc in day1.usable_locations:
            raw = openaq_client.fetch_location_readings(loc, dt_from, ref_now)
            if not raw.empty:
                cleaned, _ = clean_station_readings(raw, station_id=f"openaq:{loc.id}")
                readings_count += upsert_readings(session, cleaned)

    for st in proxy_stations:
        aq_df = openmeteo_client.fetch_air_quality(
            lat=st.lat,
            lon=st.lon,
            station_id=st.id,
            past_days=past_days,
            forecast_days=forecast_days,
        )
        # Keep observed/past hours in readings (ts_utc <= now) so forecasts stay separate.
        observed_aq = aq_df[aq_df["ts_utc"] <= ref_now].copy()
        if not observed_aq.empty:
            cleaned_aq, _ = clean_station_readings(observed_aq, station_id=st.id)
            readings_count += upsert_readings(session, cleaned_aq)

        weather_df = openmeteo_client.fetch_weather(
            lat=st.lat,
            lon=st.lon,
            past_days=past_days,
            forecast_days=forecast_days,
            use_archive=False,
        )
        if not weather_df.empty:
            weather_count += upsert_weather(session, weather_df)

    return IngestSummary(
        stations_upserted=stations_count,
        readings_upserted=readings_count,
        weather_upserted=weather_count,
        using_proxy_labels=day1.using_proxy_labels,
        day1_reason=day1.reason,
    )


def build_arg_parser() -> argparse.ArgumentParser:
    """Build CLI argument parser for airsense.ingest.backfill."""
    parser = argparse.ArgumentParser(description="AirSense data ingestion and backfill CLI")
    parser.add_argument(
        "--mode",
        choices=["check", "backfill", "hourly"],
        default="hourly",
        help="Execution mode: Day-1 station check, historical backfill, or hourly ingest.",
    )
    parser.add_argument(
        "--months",
        type=int,
        default=18,
        help="Months of history to backfill (12-24).",
    )
    parser.add_argument(
        "--days",
        type=int,
        default=None,
        help="Optional explicit day count override for smoke runs.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for Phase 1 ingestion jobs."""
    args = build_arg_parser().parse_args(argv)
    settings = get_settings()
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )

    engine = create_db_engine(settings.database_url)
    session_factory = create_session_factory(engine)

    openaq_client: OpenAQClient | None = (
        OpenAQClient(api_key=settings.openaq_api_key) if settings.openaq_api_key else None
    )
    openmeteo_client = OpenMeteoClient()

    try:
        if args.mode == "check":
            res = run_day1_check(settings=settings, openaq_client=openaq_client)
            print(
                f"Day-1 Check: total={res.total_found}, usable={len(res.usable_locations)}, "
                f"using_proxy_labels={res.using_proxy_labels} | {res.reason}"
            )
            return 0

        with session_factory() as session:
            if args.mode == "backfill":
                summary = backfill_history(
                    session=session,
                    settings=settings,
                    openmeteo_client=openmeteo_client,
                    openaq_client=openaq_client,
                    months=args.months,
                    days_override=args.days,
                )
            else:
                summary = ingest_hourly(
                    session=session,
                    settings=settings,
                    openmeteo_client=openmeteo_client,
                    openaq_client=openaq_client,
                )
            print(
                f"Ingest ({args.mode}): stations={summary.stations_upserted}, "
                f"readings={summary.readings_upserted}, weather={summary.weather_upserted}, "
                f"proxy_labels={summary.using_proxy_labels} | {summary.day1_reason}"
            )
            return 0
    finally:
        openmeteo_client.close()
        if openaq_client is not None:
            openaq_client.close()


if __name__ == "__main__":
    raise SystemExit(main())
