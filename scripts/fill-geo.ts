// trips/<slug>/trip.draft.json → trips/<slug>/trip.json
// Draft = trip.json where places may carry `q` (geocode query) instead of lat/lng,
// and stops may carry `mode` (walk|drive|transit|taxi) for the leg to the next stop.
// Fills lat/lng (Nominatim, 1 req/s), town (last part of `q`) and legToNext (OSRM demo,
// with a fallback estimate). Everything else, `map` included, passes through unchanged.
// Usage: npx tsx scripts/fill-geo.ts <slug>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const UA = 'paperplane-trip-generator';
const slug = process.argv[2];
if (!slug) throw new Error('usage: fill-geo.ts <slug>');
const dir = join(import.meta.dirname, '..', 'trips', slug);
const draft = JSON.parse(readFileSync(join(dir, 'trip.draft.json'), 'utf8'));
const cachePath = join(dir, '.geocache.json');
const cache: Record<string, [number, number]> = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const round = (n: number, d = 5) => Math.round(n * 10 ** d) / 10 ** d;

async function geocode(q: string): Promise<[number, number]> {
  if (cache[q]) return cache[q];
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  const hits = (await res.json()) as { lat: string; lon: string }[];
  await sleep(1100);
  if (!hits.length) throw new Error(`geocode: no result for "${q}"`);
  cache[q] = [round(+hits[0].lat), round(+hits[0].lon)];
  return cache[q];
}

const failed: string[] = [];
async function fill(place: any, withTown = false) {
  // Maps searches "name, town" to open the place itself (hours, phone). "Via Rossini 34, Pesaro"
  // → "Pesaro"; a query without a comma names no town. An explicit draft `town` wins.
  if (withTown && !place.town && place.q?.includes(',')) place.town = place.q.split(',').at(-1).trim();
  if (place.lat == null && place.q) {
    try { [place.lat, place.lng] = await geocode(place.q); } catch { failed.push(place.q); return; }
  }
  delete place.q;
}

function haversineKm(a: any, b: any) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function route(a: any, b: any, mode: string): Promise<{ km: number; min: number; path?: [number, number][] }> {
  // The public OSRM demo routes "foot" like a car (one-way streets), which badly
  // overestimates short urban walks, so walking legs use a detour-factor estimate.
  if (mode === 'walk') {
    const km = haversineKm(a, b) * 1.3;
    return { km, min: (km / 4.5) * 60 };
  }
  const profile = 'driving';
  try {
    const url = `https://router.project-osrm.org/route/v1/${profile}/${a.lng},${a.lat};${b.lng},${b.lat}?overview=simplified&geometries=geojson`;
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const j = (await res.json()) as any;
    await sleep(600);
    const r = j.routes?.[0];
    if (!r) throw new Error('no route');
    // the road's shape for map pages: [lat, lng], thinned to at most ~60 points
    const coords: [number, number][] = (r.geometry?.coordinates ?? []).map(([lng, lat]: [number, number]) => [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5]);
    const step = Math.max(1, Math.ceil(coords.length / 60));
    const path = coords.filter((_, i) => i % step === 0 || i === coords.length - 1);
    return { km: r.distance / 1000, min: r.duration / 60 + 5, ...(path.length > 1 ? { path } : {}) }; // +5' parking
  } catch {
    const km = haversineKm(a, b) * 1.3;
    return { km, min: (km / (km < 8 ? 35 : 70)) * 60 + 5 };
  }
}

const travel: Record<string, string> = { walk: 'walking', drive: 'driving', taxi: 'driving', transit: 'transit' };

await fill(draft.base);
for (const day of draft.days) {
  for (const s of day.stops) { await fill(s, true); if (s.planB) await fill(s.planB, true); }
}
writeFileSync(cachePath, JSON.stringify(cache, null, 2));
if (failed.length) {
  console.error(`geocode failed for:\n  ${[...new Set(failed)].join('\n  ')}\nFix the "q" values (or set lat/lng) and rerun.`);
  process.exit(1);
}
for (const day of draft.days) {
  for (let i = 0; i < day.stops.length; i++) {
    const s = day.stops[i], next = day.stops[i + 1];
    const mode = s.mode ?? 'walk';
    delete s.mode;
    if (!next) { delete s.legToNext; continue; }
    const { km, min, path } = await route(s, next, mode);
    s.legToNext = {
      mode,
      minutes: Math.max(1, Math.round(min)),
      distanceKm: Math.round(km * 10) / 10,
      ...(s.legNote ? { note: s.legNote } : {}),
      mapsUrl: `https://www.google.com/maps/dir/?api=1&origin=${s.lat},${s.lng}&destination=${next.lat},${next.lng}&travelmode=${travel[mode]}`,
      ...(path ? { path } : {}),
    };
    delete s.legNote;
  }
  for (const s of day.stops) {
    const km = haversineKm(draft.base, s);
    if (km > 60 && !s.enRoute) console.warn(`! ${s.id} ${s.name} is ${km.toFixed(0)} km from base — check geocoding`); // stops on the drive may be far
  }
}
draft.generatedAt = new Date().toISOString();
writeFileSync(cachePath, JSON.stringify(cache, null, 2));
writeFileSync(join(dir, 'trip.json'), JSON.stringify(draft, null, 2) + '\n');
console.log(`wrote trips/${slug}/trip.json`);
