import {similarity} from './airQualityMath.ts';

export interface StationMeta {
  id: string;
  slug: string;
  name: string;
  lat: number;
  lon: number;
  aliases: string[];
}

export const STATIONS: StationMeta[] = [
  {
    id: 'openmeteo:gachibowli',
    slug: 'gachibowli',
    name: 'Gachibowli',
    lat: 17.4401,
    lon: 78.3489,
    aliases: ['gachibowli', 'financial district', 'nanakramguda', 'kokapet', 'tellapur', 'narsingi', 'iiit'],
  },
  {
    id: 'openmeteo:hitec_city',
    slug: 'hitec_city',
    name: 'HITEC City',
    lat: 17.4435,
    lon: 78.3772,
    aliases: ['hitec city', 'hitech city', 'hi-tech city', 'madhapur', 'kondapur', 'mindspace', 'raidurg', 'durgam cheruvu', 'cyber towers'],
  },
  {
    id: 'openmeteo:jubilee_hills',
    slug: 'jubilee_hills',
    name: 'Jubilee Hills',
    lat: 17.4326,
    lon: 78.4071,
    aliases: ['jubilee hills', 'film nagar', 'yousufguda', 'kbr park', 'manikonda', 'shaikpet'],
  },
  {
    id: 'openmeteo:secunderabad',
    slug: 'secunderabad',
    name: 'Secunderabad',
    lat: 17.4399,
    lon: 78.4983,
    aliases: ['secunderabad', 'begumpet', 'marredpally', 'alwal', 'trimulgherry', 'tarnaka', 'paradise', 'sainikpuri'],
  },
  {
    id: 'openmeteo:banjara_hills',
    slug: 'banjara_hills',
    name: 'Banjara Hills',
    lat: 17.4156,
    lon: 78.4347,
    aliases: ['banjara hills', 'somajiguda', 'panjagutta', 'ameerpet', 'khairatabad', 'mehdipatnam', 'masab tank', 'hussain sagar', 'tank bund'],
  },
  {
    id: 'openmeteo:kukatpally',
    slug: 'kukatpally',
    name: 'Kukatpally',
    lat: 17.4948,
    lon: 78.3996,
    aliases: ['kukatpally', 'kphb', 'miyapur', 'bachupally', 'nizampet', 'moosapet', 'sanathnagar', 'balanagar', 'chandanagar', 'lingampally', 'pashamylaram'],
  },
  {
    id: 'openmeteo:uppal',
    slug: 'uppal',
    name: 'Uppal',
    lat: 17.4058,
    lon: 78.5591,
    aliases: ['uppal', 'habsiguda', 'nacharam', 'lb nagar', 'dilsukhnagar', 'nagole', 'boduppal', 'ghatkesar', 'ecill', 'ecil'],
  },
  {
    id: 'openmeteo:charminar',
    slug: 'charminar',
    name: 'Charminar',
    lat: 17.3616,
    lon: 78.4747,
    aliases: ['charminar', 'old city', 'zoo park', 'bahadurpura', 'abids', 'koti', 'nampally', 'malakpet', 'attapur', 'rajendranagar', 'shamshabad'],
  },
];

export const INDIA_METRO_STATIONS: StationMeta[] = [
  {id: 'india:hyderabad', slug: 'hyderabad', name: 'Hyderabad', lat: 17.385, lon: 78.4867, aliases: ['hyderabad']},
  {id: 'india:new_delhi', slug: 'new_delhi', name: 'New Delhi', lat: 28.6139, lon: 77.209, aliases: ['delhi', 'new delhi', 'ncr']},
  {id: 'india:mumbai', slug: 'mumbai', name: 'Mumbai', lat: 19.076, lon: 72.8777, aliases: ['mumbai', 'bombay']},
  {id: 'india:bengaluru', slug: 'bengaluru', name: 'Bengaluru', lat: 12.9716, lon: 77.5946, aliases: ['bengaluru', 'bangalore']},
  {id: 'india:chennai', slug: 'chennai', name: 'Chennai', lat: 13.0827, lon: 80.2707, aliases: ['chennai', 'madras']},
  {id: 'india:kolkata', slug: 'kolkata', name: 'Kolkata', lat: 22.5726, lon: 88.3639, aliases: ['kolkata', 'calcutta']},
  {id: 'india:pune', slug: 'pune', name: 'Pune', lat: 18.5204, lon: 73.8567, aliases: ['pune']},
  {id: 'india:ahmedabad', slug: 'ahmedabad', name: 'Ahmedabad', lat: 23.0225, lon: 72.5714, aliases: ['ahmedabad']},
  {id: 'india:visakhapatnam', slug: 'visakhapatnam', name: 'Visakhapatnam', lat: 17.6868, lon: 83.2185, aliases: ['visakhapatnam', 'vizag']},
  {id: 'india:jaipur', slug: 'jaipur', name: 'Jaipur', lat: 26.9124, lon: 75.7873, aliases: ['jaipur']},
];

export const GLOBAL_CITY_STATIONS: StationMeta[] = [
  {id: 'global:london', slug: 'london', name: 'London', lat: 51.5072, lon: -0.1276, aliases: ['london']},
  {id: 'global:new_york', slug: 'new_york', name: 'New York', lat: 40.7128, lon: -74.006, aliases: ['new york', 'nyc']},
  {id: 'global:tokyo', slug: 'tokyo', name: 'Tokyo', lat: 35.6762, lon: 139.6503, aliases: ['tokyo']},
  {id: 'global:singapore', slug: 'singapore', name: 'Singapore', lat: 1.3521, lon: 103.8198, aliases: ['singapore']},
  {id: 'global:paris', slug: 'paris', name: 'Paris', lat: 48.8566, lon: 2.3522, aliases: ['paris']},
  {id: 'global:dubai', slug: 'dubai', name: 'Dubai', lat: 25.2048, lon: 55.2708, aliases: ['dubai']},
  {id: 'global:sydney', slug: 'sydney', name: 'Sydney', lat: -33.8688, lon: 151.2093, aliases: ['sydney']},
  {id: 'global:los_angeles', slug: 'los_angeles', name: 'Los Angeles', lat: 34.0522, lon: -118.2437, aliases: ['los angeles', 'la']},
];

export const ALL_PRESET_STATIONS: StationMeta[] = [
  ...STATIONS,
  ...INDIA_METRO_STATIONS.filter((s) => s.slug !== 'hyderabad'),
  ...GLOBAL_CITY_STATIONS,
];

export function resolveLocality(query: string): {
  matched: StationMeta | null;
  displayLocality: string;
  suggestions: string[];
} {
  const q = query.trim().toLowerCase();
  if (!q || q === 'hyderabad' || q === 'hyd') {
    return {matched: STATIONS[0], displayLocality: 'Gachibowli', suggestions: []};
  }

  for (const st of STATIONS) {
    if (st.name.toLowerCase() === q || st.slug === q) {
      return {matched: st, displayLocality: st.name, suggestions: []};
    }
    for (const alias of st.aliases) {
      if (alias === q) {
        const pretty = query.trim().replace(/\b\w/g, (c) => c.toUpperCase());
        return {matched: st, displayLocality: pretty, suggestions: []};
      }
    }
  }

  const scored: Array<{station: StationMeta; label: string; score: number}> = [];
  for (const st of STATIONS) {
    scored.push({station: st, label: st.name, score: similarity(q, st.name.toLowerCase())});
    for (const alias of st.aliases) {
      let s = similarity(q, alias);
      if (alias.includes(q) || q.includes(alias)) s = Math.max(s, 0.82);
      scored.push({station: st, label: st.name, score: s});
    }
  }
  scored.sort((a, b) => b.score - a.score);

  if (scored[0] && scored[0].score >= 0.62) {
    return {matched: scored[0].station, displayLocality: scored[0].station.name, suggestions: []};
  }

  const uniqueSuggestions: string[] = [];
  for (const item of scored) {
    if (!uniqueSuggestions.includes(item.label)) {
      uniqueSuggestions.push(item.label);
    }
    if (uniqueSuggestions.length >= 4) break;
  }
  return {matched: null, displayLocality: query, suggestions: uniqueSuggestions};
}
