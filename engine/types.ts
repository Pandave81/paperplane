// Shapes of trips/<slug>/trip.json and theme.json (see schema/*.schema.json).
export type ArchetypeId =
  | 'tower' | 'dome' | 'bridge' | 'arch' | 'castle' | 'lighthouse' | 'ferris-wheel'
  | 'colonnade' | 'house-row' | 'tree-cluster' | 'sea-waves' | 'mountain' | 'generic-building';

export interface Place { name: string; lat: number; lng: number }

export interface Leg {
  mode: 'walk' | 'transit' | 'drive' | 'taxi';
  minutes: number;
  distanceKm?: number;
  note?: string;
  mapsUrl: string;
}

export interface Stop extends Place {
  id: string;
  archetype: ArchetypeId;
  time: { start: string; end: string };
  indoor: boolean;
  summary: string;
  details?: string;
  booking?: { required: boolean; url?: string; notes?: string };
  tags?: string[];
  planB?: Place & { archetype: ArchetypeId; summary: string };
  legToNext?: Leg;
}

export interface Day {
  id: string;
  date: string;
  title: string;
  mood?: 'lento' | 'intenso';
  tips?: string[];
  stops: Stop[];
}

export interface Trip {
  version: 1;
  slug: string;
  title: string;
  subtitle?: string;
  timezone: string;
  dates: { start: string; end: string };
  travellers?: string[];
  base: Place;
  days: Day[];
  memories?: unknown[];
  generatedAt?: string;
}

export interface Theme {
  version: 1;
  palette: { paper: string; ink: string; accent: string; secondary: [string, string, string]; shadow: string };
  paper: { texture: 'cotton' | 'kraft' | 'watercolor' | 'linen'; grain: number; thicknessMm: number };
  typography: { display: string; body: string };
  terrain: 'flat' | 'hills' | 'coast' | 'coast-hills' | 'mountains' | 'lagoon';
  ornament: 'none' | 'maiolica' | 'azulejo' | 'waves' | 'stripes';
  cover: { material: 'cloth' | 'board' | 'kraft'; emboss: boolean; image?: string | null };
}
