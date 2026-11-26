export type CpcbCategory =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe';

export const CPCB_COLORS: Record<CpcbCategory, string> = {
  Good: '#009865',
  Satisfactory: '#98CB4F',
  Moderate: '#FFDE33',
  Poor: '#FF9933',
  'Very Poor': '#CC0033',
  Severe: '#7E0023',
};

export const CPCB_TEXT_ON_BG: Record<CpcbCategory, string> = {
  Good: '#FFFFFF',
  Satisfactory: '#0F172A',
  Moderate: '#0F172A',
  Poor: '#0F172A',
  'Very Poor': '#FFFFFF',
  Severe: '#FFFFFF',
};

export const HYDERABAD_LOCALITIES = [
  {slug: 'gachibowli', name: 'Gachibowli', lat: 17.4401, lon: 78.3489},
  {slug: 'hitec_city', name: 'HITEC City', lat: 17.4435, lon: 78.3772},
  {slug: 'jubilee_hills', name: 'Jubilee Hills', lat: 17.4326, lon: 78.4071},
  {slug: 'secunderabad', name: 'Secunderabad', lat: 17.4399, lon: 78.4983},
  {slug: 'banjara_hills', name: 'Banjara Hills', lat: 17.4156, lon: 78.4347},
  {slug: 'kukatpally', name: 'Kukatpally', lat: 17.4948, lon: 78.3996},
  {slug: 'uppal', name: 'Uppal', lat: 17.4058, lon: 78.5591},
  {slug: 'charminar', name: 'Charminar', lat: 17.3616, lon: 78.4747},
] as const;

export type HealthProfileId = 'general' | 'asthma' | 'child' | 'elderly' | 'runner' | 'pregnant';

export const HEALTH_PROFILES: ReadonlyArray<{id: HealthProfileId; label: string; note: string}> = [
  {id: 'general', label: 'General Adult', note: 'Standard CPCB/WHO outdoor exposure thresholds'},
  {id: 'runner', label: 'Outdoor Runner', note: 'Elevated ventilation rate during workouts'},
  {id: 'asthma', label: 'Asthma / Respiratory', note: 'Strict fine-particulate airway sensitivity'},
  {id: 'child', label: 'Child', note: 'Developing lungs, outdoor play guidance'},
  {id: 'elderly', label: 'Older Adult (65+)', note: 'Cardiopulmonary protective thresholds'},
  {id: 'pregnant', label: 'Pregnant', note: 'Maternal and fetal fine-PM precautions'},
];

export type ActivityId = 'run' | 'walk' | 'kids' | 'commute';

export const ACTIVITIES: ReadonlyArray<{id: ActivityId; label: string}> = [
  {id: 'run', label: 'Run'},
  {id: 'walk', label: 'Walk'},
  {id: 'kids', label: 'Kids Outdoor'},
  {id: 'commute', label: 'Commute'},
];
