"""Hyderabad locality resolver with rapidfuzz matching and Open-Meteo geocoding fallback."""

from __future__ import annotations

import math
from dataclasses import dataclass

import httpx
from rapidfuzz import fuzz, process

OPENMETEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
HYDERABAD_CENTER_LAT = 17.3850
HYDERABAD_CENTER_LON = 78.4867
MAX_HYDERABAD_RADIUS_KM = 60.0


@dataclass(frozen=True)
class LocalityInfo:
    """Resolved Hyderabad locality coordinates and nearest station slug."""

    name: str
    slug: str
    lat: float
    lon: float
    station_id: str
    match_source: str


KNOWN_LOCALITIES: dict[str, tuple[str, float, float, str]] = {
    "gachibowli": ("Gachibowli", 17.4401, 78.3489, "openmeteo:gachibowli"),
    "hitec city": ("HITEC City", 17.4435, 78.3772, "openmeteo:hitec_city"),
    "jubilee hills": ("Jubilee Hills", 17.4326, 78.4071, "openmeteo:jubilee_hills"),
    "secunderabad": ("Secunderabad", 17.4399, 78.4983, "openmeteo:secunderabad"),
    "banjara hills": ("Banjara Hills", 17.4156, 78.4347, "openmeteo:banjara_hills"),
    "kukatpally": ("Kukatpally", 17.4948, 78.3996, "openmeteo:kukatpally"),
    "uppal": ("Uppal", 17.4058, 78.5591, "openmeteo:uppal"),
    "charminar": ("Charminar", 17.3616, 78.4747, "openmeteo:charminar"),
    "madhapur": ("Madhapur", 17.4486, 78.3908, "openmeteo:hitec_city"),
    "begumpet": ("Begumpet", 17.4447, 78.4664, "openmeteo:secunderabad"),
}


class LocalityNotFoundError(ValueError):
    """Raised when a locality cannot be resolved, carrying fuzzy suggestions."""

    def __init__(self, query: str, suggestions: list[str]) -> None:
        self.query = query
        self.suggestions = suggestions
        super().__init__(
            f"Unknown Hyderabad locality '{query}'. Suggestions: {', '.join(suggestions)}"
        )


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in kilometers."""
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(math.sqrt(a))


def nearest_station_id(lat: float, lon: float) -> str:
    """Return the nearest known Hyderabad station_id for given coordinates."""
    best_sid = "openmeteo:gachibowli"
    best_dist = float("inf")
    for _, s_lat, s_lon, sid in KNOWN_LOCALITIES.values():
        d = haversine_km(lat, lon, s_lat, s_lon)
        if d < best_dist:
            best_dist = d
            best_sid = sid
    return best_sid


def resolve_locality(
    query: str,
    http_client: httpx.Client | None = None,
    enable_geocoding: bool = True,
) -> LocalityInfo:
    """Resolve a locality string via exact/rapidfuzz match or Open-Meteo geocoding."""
    cleaned = " ".join(query.strip().lower().split())
    if not cleaned:
        raise LocalityNotFoundError(query, [v[0] for v in list(KNOWN_LOCALITIES.values())[:5]])

    if cleaned in KNOWN_LOCALITIES:
        name, lat, lon, sid = KNOWN_LOCALITIES[cleaned]
        return LocalityInfo(
            name=name,
            slug=cleaned.replace(" ", "_"),
            lat=lat,
            lon=lon,
            station_id=sid,
            match_source="dictionary_exact",
        )

    keys = list(KNOWN_LOCALITIES.keys())
    match = process.extractOne(cleaned, keys, scorer=fuzz.WRatio)
    if match is not None and match[1] >= 78.0:
        matched_key = match[0]
        name, lat, lon, sid = KNOWN_LOCALITIES[matched_key]
        return LocalityInfo(
            name=name,
            slug=matched_key.replace(" ", "_"),
            lat=lat,
            lon=lon,
            station_id=sid,
            match_source="rapidfuzz",
        )

    if enable_geocoding:
        owns = http_client is None
        client = http_client or httpx.Client(timeout=6.0)
        try:
            resp = client.get(
                OPENMETEO_GEOCODE_URL,
                params={"name": f"{query.strip()} Hyderabad", "count": 5, "language": "en"},
            )
            if resp.status_code == 200:
                results = resp.json().get("results") or []
                for item in results:
                    lat = float(item["latitude"])
                    lon = float(item["longitude"])
                    if (
                        haversine_km(lat, lon, HYDERABAD_CENTER_LAT, HYDERABAD_CENTER_LON)
                        <= MAX_HYDERABAD_RADIUS_KM
                    ):
                        display = str(item.get("name") or query.strip())
                        return LocalityInfo(
                            name=display,
                            slug=display.lower().replace(" ", "_"),
                            lat=lat,
                            lon=lon,
                            station_id=nearest_station_id(lat, lon),
                            match_source="openmeteo_geocoding",
                        )
        except httpx.HTTPError:
            pass
        finally:
            if owns:
                client.close()

    top_matches = process.extract(cleaned, keys, scorer=fuzz.WRatio, limit=3)
    suggestions = [KNOWN_LOCALITIES[m[0]][0] for m in top_matches]
    raise LocalityNotFoundError(query=query, suggestions=suggestions)
