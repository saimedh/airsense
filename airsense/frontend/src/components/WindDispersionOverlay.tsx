import {useEffect, useRef} from 'react';
import {useMap} from 'react-leaflet';
import type {DispersionResponse} from '../api/client';

interface WindDispersionOverlayProps {
  dispersion?: DispersionResponse;
  showVectors: boolean;
  showInversion: boolean;
  animated: boolean;
  selectedCorridorId?: string | null;
}

interface FlowParticle {
  lat: number;
  lon: number;
  age: number;
  maxAge: number;
  trail: Array<{lat: number; lon: number}>;
}

// Hyderabad metropolitan dispersion viewport bounds
const HYD_BOUNDS = {
  minLat: 17.28,
  maxLat: 17.58,
  minLon: 78.21,
  maxLon: 78.63,
};

function spawnParticle(): FlowParticle {
  const lat = HYD_BOUNDS.minLat + Math.random() * (HYD_BOUNDS.maxLat - HYD_BOUNDS.minLat);
  const lon = HYD_BOUNDS.minLon + Math.random() * (HYD_BOUNDS.maxLon - HYD_BOUNDS.minLon);
  return {
    lat,
    lon,
    age: Math.floor(Math.random() * 60),
    maxAge: 75 + Math.floor(Math.random() * 55),
    trail: [{lat, lon}],
  };
}

function interpolateWindAt(
  lat: number,
  lon: number,
  stations: DispersionResponse['stations'],
): {vxLon: number; vyLat: number; speedKmh: number; blowToDeg: number} {
  if (stations.length === 0) {
    return {vxLon: 0, vyLat: 0, speedKmh: 6, blowToDeg: 180};
  }

  let weightSum = 0;
  let uSum = 0;
  let vSum = 0;
  let speedSum = 0;

  for (const st of stations) {
    const dLat = lat - st.lat;
    const dLon = lon - st.lon;
    const distSq = dLat * dLat + dLon * dLon;
    const w = 1 / (distSq + 0.00045);
    const rad = (st.blow_to_deg * Math.PI) / 180;
    const u = Math.sin(rad) * st.wind_speed_kmh;
    const v = Math.cos(rad) * st.wind_speed_kmh;
    uSum += u * w;
    vSum += v * w;
    speedSum += st.wind_speed_kmh * w;
    weightSum += w;
  }

  const uAvg = uSum / weightSum;
  const vAvg = vSum / weightSum;
  const speedKmh = Math.max(2.5, speedSum / weightSum);
  const blowToDeg = ((Math.atan2(uAvg, vAvg) * 180) / Math.PI + 360) % 360;

  // Convert km/h drift into gentle geographic step per animation frame
  const stepScale = 0.000042 * Math.max(3.5, Math.min(20, speedKmh));
  const rad = (blowToDeg * Math.PI) / 180;
  return {
    vxLon: Math.sin(rad) * stepScale,
    vyLat: Math.cos(rad) * stepScale,
    speedKmh,
    blowToDeg,
  };
}

function kmToCanvasPixels(
  map: ReturnType<typeof useMap>,
  lat: number,
  lon: number,
  radiusKm: number,
): number {
  const center = map.latLngToContainerPoint([lat, lon]);
  const dLat = radiusKm / 111.32;
  const edge = map.latLngToContainerPoint([lat + dLat, lon]);
  return Math.max(18, Math.abs(center.y - edge.y));
}

export function WindDispersionOverlay({
  dispersion,
  showVectors,
  showInversion,
  animated,
  selectedCorridorId = null,
}: WindDispersionOverlayProps) {
  const map = useMap();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<FlowParticle[]>([]);

  useEffect(() => {
    const container = map.getContainer();
    const canvas = document.createElement('canvas');
    canvas.className = 'airsense-wind-overlay';
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';
    // Above Leaflet tile & vector overlay panes (400), below popups/tooltips (650/700)
    canvas.style.zIndex = '460';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);
    canvasRef.current = canvas;

    if (particlesRef.current.length === 0) {
      particlesRef.current = Array.from({length: 72}, () => spawnParticle());
    }

    const syncSize = () => {
      const size = map.getSize();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(size.x * dpr));
      canvas.height = Math.max(1, Math.round(size.y * dpr));
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    };

    syncSize();
    map.on('resize', syncSize);

    return () => {
      map.off('resize', syncSize);
      canvas.remove();
      canvasRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shouldAnimate = animated && !prefersReducedMotion;

    let rafId = 0;
    let phase = 0;

    const drawArrowhead = (
      x: number,
      y: number,
      angleRad: number,
      size: number,
      color: string,
      alpha = 1,
    ) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angleRad);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size * 0.72, -size * 0.58);
      ctx.lineTo(-size * 0.35, 0);
      ctx.lineTo(-size * 0.72, size * 0.58);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawInversionZones = (timePhase: number) => {
      if (!showInversion || !dispersion) return;

      for (const corridor of dispersion.corridors) {
        const risk = corridor.inversion_risk ?? dispersion.city_summary.inversion_risk;
        const blh = corridor.boundary_layer_m ?? dispersion.city_summary.mean_boundary_layer_m;
        const radiusKm =
          corridor.trapping_radius_km ?? (risk === 'High' ? 5.8 : risk === 'Moderate' ? 4.2 : 2.8);
        const blowToDeg = corridor.blow_to_deg ?? (dispersion.city_summary.dominant_wind_from_deg + 180) % 360;
        const isSelected = selectedCorridorId === corridor.id;

        // Slightly shift thermal cap centroid downwind along industrial plume axis
        const rad = (blowToDeg * Math.PI) / 180;
        const shiftKm = radiusKm * 0.24;
        const capLat = corridor.lat + (shiftKm / 111.32) * Math.cos(rad);
        const capLon =
          corridor.lon +
          (shiftKm / (111.32 * Math.cos((corridor.lat * Math.PI) / 180))) * Math.sin(rad);

        const pt = map.latLngToContainerPoint([capLat, capLon]);
        const rPx = kmToCanvasPixels(map, capLat, capLon, radiusKm);

        const palette =
          risk === 'High'
            ? {
                rgb: '220, 38, 38',
                stroke: '#B91C1C',
                badgeBg: 'rgba(153, 27, 27, 0.92)',
                label: `HIGH INVERSION · ${blh}m BLH`,
              }
            : risk === 'Moderate'
              ? {
                  rgb: '217, 119, 6',
                  stroke: '#B45309',
                  badgeBg: 'rgba(146, 64, 14, 0.90)',
                  label: `MOD INVERSION · ${blh}m BLH`,
                }
              : {
                  rgb: '71, 85, 105',
                  stroke: '#475569',
                  badgeBg: 'rgba(51, 65, 85, 0.86)',
                  label: `WELL MIXED · ${blh}m BLH`,
                };

        // 1. Radial thermal-cap gradient fill
        const grad = ctx.createRadialGradient(pt.x, pt.y, rPx * 0.08, pt.x, pt.y, rPx);
        grad.addColorStop(0, `rgba(${palette.rgb}, ${risk === 'High' ? 0.3 : 0.18})`);
        grad.addColorStop(0.58, `rgba(${palette.rgb}, ${risk === 'High' ? 0.14 : 0.08})`);
        grad.addColorStop(1, `rgba(${palette.rgb}, 0.0)`);

        ctx.save();
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rPx, 0, Math.PI * 2);
        ctx.fill();

        // 2. Diagonal subtle thermal-trap hatching inside High-risk industrial inversion cores
        if (risk === 'High') {
          ctx.save();
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, rPx * 0.72, 0, Math.PI * 2);
          ctx.clip();
          ctx.strokeStyle = 'rgba(185, 28, 28, 0.22)';
          ctx.lineWidth = 1;
          const spacing = 9;
          for (let offset = -rPx * 1.5; offset <= rPx * 1.5; offset += spacing) {
            ctx.beginPath();
            ctx.moveTo(pt.x + offset - rPx, pt.y - rPx);
            ctx.lineTo(pt.x + offset + rPx, pt.y + rPx);
            ctx.stroke();
          }
          ctx.restore();
        }

        // 3. Outer containment contour ring
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = isSelected ? 2.2 : 1.4;
        ctx.setLineDash(risk === 'High' ? [6, 4] : [4, 5]);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rPx * 0.86, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // 4. Slow expanding thermal-trapping pulse ring for High/Moderate risk zones
        if (risk !== 'Low') {
          const pulseProgress = (timePhase * 0.22 + (corridor.lat * 10) % 1) % 1;
          const pulseR = rPx * (0.32 + pulseProgress * 0.62);
          const pulseAlpha = (1 - pulseProgress) * (risk === 'High' ? 0.55 : 0.35);
          ctx.strokeStyle = `rgba(${palette.rgb}, ${pulseAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pulseR, 0, Math.PI * 2);
          ctx.stroke();
        }

        // 5. Crisp typographic callout tag anchored at top edge of corridor zone
        ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, monospace';
        const textWidth = ctx.measureText(palette.label).width;
        const padX = 6;
        const boxW = textWidth + padX * 2;
        const boxH = 16;
        const labelX = pt.x - boxW / 2;
        const labelY = pt.y - rPx * 0.86 - boxH - 4;

        ctx.fillStyle = palette.badgeBg;
        ctx.beginPath();
        ctx.roundRect(labelX, labelY, boxW, boxH, 2);
        ctx.fill();

        ctx.fillStyle = '#FAF9F6';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(palette.label, pt.x, labelY + boxH / 2 + 0.5);

        ctx.restore();
      }
    };

    const drawWindVectors = (timePhase: number) => {
      if (!showVectors || !dispersion) return;
      const stations = dispersion.stations;

      // 1. Flowing ambient wind streamlines across the Hyderabad basin
      ctx.save();
      ctx.lineCap = 'round';
      for (const p of particlesRef.current) {
        if (shouldAnimate) {
          const field = interpolateWindAt(p.lat, p.lon, stations);
          p.lat += field.vyLat;
          p.lon += field.vxLon;
          p.age += 1;
          p.trail.push({lat: p.lat, lon: p.lon});
          if (p.trail.length > 14) p.trail.shift();

          const outOfBounds =
            p.lat < HYD_BOUNDS.minLat ||
            p.lat > HYD_BOUNDS.maxLat ||
            p.lon < HYD_BOUNDS.minLon ||
            p.lon > HYD_BOUNDS.maxLon;

          if (p.age >= p.maxAge || outOfBounds) {
            const fresh = spawnParticle();
            p.lat = fresh.lat;
            p.lon = fresh.lon;
            p.age = 0;
            p.maxAge = fresh.maxAge;
            p.trail = [{lat: p.lat, lon: p.lon}];
          }
        } else if (p.trail.length < 6) {
          // Build short static streamline segments for reduced-motion / paused mode
          const field = interpolateWindAt(p.lat, p.lon, stations);
          p.trail = Array.from({length: 7}, (_, idx) => ({
            lat: p.lat + field.vyLat * idx * 2.5,
            lon: p.lon + field.vxLon * idx * 2.5,
          }));
        }

        if (p.trail.length < 2) continue;

        const lifeRatio = p.age / p.maxAge;
        const fade = shouldAnimate
          ? Math.sin(Math.min(1, lifeRatio) * Math.PI)
          : 0.72;
        if (fade <= 0.04) continue;

        const headPt = map.latLngToContainerPoint([
          p.trail[p.trail.length - 1].lat,
          p.trail[p.trail.length - 1].lon,
        ]);
        const tailPt = map.latLngToContainerPoint([p.trail[0].lat, p.trail[0].lon]);

        const grad = ctx.createLinearGradient(tailPt.x, tailPt.y, headPt.x, headPt.y);
        grad.addColorStop(0, 'rgba(30, 58, 138, 0.0)');
        grad.addColorStop(0.5, `rgba(30, 58, 138, ${(0.34 * fade).toFixed(3)})`);
        grad.addColorStop(1, `rgba(37, 99, 235, ${(0.78 * fade).toFixed(3)})`);

        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        for (let i = 0; i < p.trail.length; i += 1) {
          const pt = map.latLngToContainerPoint([p.trail[i].lat, p.trail[i].lon]);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();

        // Tiny directional tip dot at streamline head
        ctx.fillStyle = `rgba(30, 58, 138, ${(0.82 * fade).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(headPt.x, headPt.y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 2. Crisp animated vector shafts & traveling chevrons at each monitoring station
      ctx.save();
      for (const st of stations) {
        const start = map.latLngToContainerPoint([st.lat, st.lon]);
        const end = map.latLngToContainerPoint([st.vector_end_lat, st.vector_end_lon]);
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const len = Math.hypot(dx, dy);
        if (len < 6) continue;

        const angle = Math.atan2(dy, dx);

        // Soft halo behind shaft for map legibility over roads/labels
        ctx.strokeStyle = 'rgba(250, 249, 246, 0.78)';
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();

        // Main lapis-cobalt vector shaft with animated flowing dash
        ctx.strokeStyle = '#1E3A8A';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 5]);
        ctx.lineDashOffset = shouldAnimate ? -timePhase * 22 : 0;
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Animated pulse chevron gliding from station toward downwind arrowhead
        if (shouldAnimate) {
          const travel = (timePhase * (0.45 + Math.min(1.2, st.wind_speed_kmh / 18))) % 1;
          const cx = start.x + dx * travel;
          const cy = start.y + dy * travel;
          drawArrowhead(cx, cy, angle, 5.5, '#2563EB', Math.sin(travel * Math.PI) * 0.9);
        }

        // Fixed terminal arrowhead at vector end
        drawArrowhead(end.x, end.y, angle, 7.5, '#1E3A8A', 0.95);
      }
      ctx.restore();
    };

    const renderFrame = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const size = map.getSize();
      ctx.clearRect(0, 0, size.x, size.y);

      drawInversionZones(phase);
      drawWindVectors(phase);

      if (shouldAnimate) {
        phase += 0.018;
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const handleMapMove = () => {
      if (!shouldAnimate) {
        renderFrame();
      }
    };

    map.on('move zoom moveend zoomend', handleMapMove);
    renderFrame();

    return () => {
      map.off('move zoom moveend zoomend', handleMapMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [map, dispersion, showVectors, showInversion, animated, selectedCorridorId]);

  return null;
}
