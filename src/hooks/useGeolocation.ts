import {useCallback, useState} from 'react';

export interface GpsCoords {
  lat: number;
  lon: number;
  accuracyM: number;
  capturedAt: string;
}

export type GeolocationStatus =
  | 'idle'
  | 'locating'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'error';

const STORAGE_KEY = 'airsense_gps_coords';

function readStoredCoords(): GpsCoords | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GpsCoords>;
    if (
      typeof parsed.lat === 'number' &&
      typeof parsed.lon === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lon)
    ) {
      return {
        lat: parsed.lat,
        lon: parsed.lon,
        accuracyM: typeof parsed.accuracyM === 'number' ? parsed.accuracyM : 50,
        capturedAt: typeof parsed.capturedAt === 'string' ? parsed.capturedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function useGeolocation() {
  const [coords, setCoords] = useState<GpsCoords | null>(() => readStoredCoords());
  const [status, setStatus] = useState<GeolocationStatus>(() =>
    readStoredCoords() ? 'active' : 'idle',
  );
  const [error, setError] = useState<string | null>(null);

  const requestGps = useCallback((): Promise<GpsCoords | null> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable');
      setError('Browser GPS geolocation is not supported in this environment.');
      return Promise.resolve(null);
    }

    setStatus('locating');
    setError(null);

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const next: GpsCoords = {
            lat: Number(pos.coords.latitude.toFixed(5)),
            lon: Number(pos.coords.longitude.toFixed(5)),
            accuracyM: Math.round(pos.coords.accuracy || 50),
            capturedAt: new Date().toISOString(),
          };
          setCoords(next);
          setStatus('active');
          setError(null);
          try {
            window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {
            // Ignore sessionStorage quota issues
          }
          resolve(next);
        },
        (geoErr) => {
          if (geoErr.code === geoErr.PERMISSION_DENIED) {
            setStatus('denied');
            setError(
              'Location permission was denied. Allow location access in your browser bar or search any city directly.',
            );
          } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
            setStatus('unavailable');
            setError('GPS signal is currently unavailable. Try again or search any city.');
          } else if (geoErr.code === geoErr.TIMEOUT) {
            setStatus('error');
            setError('GPS lookup timed out. Check device location services and retry.');
          } else {
            setStatus('error');
            setError(geoErr.message || 'Unable to acquire GPS coordinates.');
          }
          resolve(null);
        },
        {
          enableHighAccuracy: true,
          timeout: 12_000,
          maximumAge: 60_000,
        },
      );
    });
  }, []);

  const clearGps = useCallback(() => {
    setCoords(null);
    setStatus('idle');
    setError(null);
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }, []);

  return {
    coords,
    status,
    error,
    isLocating: status === 'locating',
    requestGps,
    clearGps,
  };
}
