// Shapes of trips/<slug>/trip.json and theme.json (see schema/*.schema.json).
export type ArchetypeId =
  | 'tower' | 'dome' | 'bridge' | 'arch' | 'castle' | 'lighthouse' | 'ferris-wheel'
  | 'colonnade' | 'house-row' | 'tree-cluster' | 'sea-waves' | 'mountain' | 'generic-building'
  | 'cafe' | 'restaurant' | 'playground';

export interface Place { name: string; lat: number; lng: number }

export interface TripPanel {
  path: string;
  ink?: string;
  hinge: 'parallel' | 'layer';
  w: number;
  h: number;
  dx?: number;
  dz?: number;
  color: 0 | 1 | 2 | 'accent' | 'paper' | 'ink';
  hex?: string;
}

export interface Leg {
  mode: 'walk' | 'transit' | 'drive' | 'taxi';
  minutes: number;
  distanceKm?: number;
  note?: string;
  mapsUrl: string;
  /** the road's shape for car and shuttle legs, [lat, lng] points (simplified), drawn on map pages */
  path?: [number, number][];
}

export interface Stop extends Place {
  id: string;
  /** a built-in ArchetypeId or a key of trip.archetypes */
  archetype: string;
  time: { start: string; end: string };
  indoor: boolean;
  summary: string;
  details?: string;
  /** confirmed: the table is booked (stays in the pocket with a tick, no longer counted as to do) */
  booking?: { required: boolean; url?: string; notes?: string; confirmed?: boolean };
  tags?: string[];
  /** Town for map searches ("name, town"), so Maps opens the place itself. */
  town?: string;
  /** exact Google Maps place query (e.g. "Rocca di Gradara"); else the coordinates are used */
  maps?: string;
  planB?: Place & { archetype: string; summary: string; town?: string; maps?: string };
  /** a stop on the drive to or from the trip (e.g. lunch on the motorway): kept off the map's framing and its routes */
  enRoute?: boolean;
  legToNext?: Leg;
}

export interface Day {
  id: string;
  date: string;
  title: string;
  mood?: 'lento' | 'intenso';
  /** backdrop for this day when it differs from the trip's (e.g. an inland day on a coast trip) */
  terrain?: Theme['terrain'];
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
  /** Landmark silhouettes made for this trip (same format as the built-in archetypes). */
  archetypes?: Record<string, { panels: TripPanel[]; note?: string }>;
  /** Endpaper map extras: coastline as [lat, lng] points (sea drawn on the side away from the base) and town labels. */
  map?: { coast?: [number, number][]; labels?: Place[] };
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
  look?: Look;
}

/** Diorama look: painted sky and ground, extruded pastel volumes, golden-hour light. */
export interface Look {
  /** day pages as maps of the day: models at their real places, legs with minutes */
  mapPages?: boolean;
  /** Paper craft look: card boxes, stacked ground, side light (implies map pages). */
  craft?: boolean;
  background: [string, string];
  sky: [string, string];
  sun: string;
  ground: [string, string];
  hills: [string, string];
  sea: string;
  light: string;
  fill: [string, string];
  /** Optional palettes by time of day; the scene blends between them. Missing → the base look all day. */
  moments?: Record<'morning' | 'noon' | 'golden' | 'night', Moment>;
}

export interface Moment {
  sky: [string, string];
  sun: string;
  ground: [string, string];
  hills: [string, string];
  sea: string;
  light: string;
  fill: [string, string];
}
