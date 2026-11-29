// Page geometry and the shared layout used by both the printed art and the
// pop-up rig, so a stop's label always sits under its model.
import type { Day, Stop, Trip } from '../types.ts';
import { archetypePanels } from '../popups/archetypes.ts';

export const S = 1.0;        // spine length (page width on mobile), world units
export const E = 0.78;       // page extent from the spine
export const FOOT = 0.16;    // a stop's footprint width
export const PX = 1536;      // canvas pixels across S
export const K = PX / S;     // pixels per world unit

/**
 * scale: models grow when a day has few stops (more room each), never shrink below 1.
 * Map pages also give ax/ad, the stop's true point on the map when the model had to step aside,
 * and edge: the model stands at the page edge for a place beyond it (a stop on the drive).
 */
export interface StopSlot { stop: Stop; index: number; x: number; d: number; scale: number; ax?: number; ad?: number; edge?: boolean; ext?: Extent }
/** A model's reach around its slot (world units): left/right of x, height, depth behind and in front of d. */
export interface Extent { l: number; r: number; h: number; back: number; front: number }
/** How far behind a standing model the floor is hidden from the reader, per unit of the model's height. */
export const HIDE = 1.1;

function extentOf(day: Day, index: number, scale: number, trip: Trip): Extent {
  const stop = day.stops[index], di = trip.days.indexOf(day);
  const variant = di + day.stops.slice(0, index).filter((s) => s.archetype === stop.archetype).length;
  const e: Extent = { l: 0, r: 0, h: 0, back: 0.01, front: 0 };
  for (const p of archetypePanels(stop.archetype, variant)) {
    if (p.hinge === 'layer') continue;
    const w = p.w * FOOT * scale, c = (p.dx ?? 0) * FOOT * scale, dz = (p.dz ?? 0) * scale;
    e.l = Math.min(e.l, c - w / 2); e.r = Math.max(e.r, c + w / 2);
    e.h = Math.max(e.h, p.h * FOOT * scale * 2);
    e.back = Math.max(e.back, (p.deep ?? 0) * FOOT * scale - dz); e.front = Math.max(e.front, dz);
  }
  return e;
}
/** Rough width of a stop's printed name (two lines when long), world units. */
export const nameWidth = (name: string) => { const n = name.length; return (n > 15 ? Math.ceil(n / 2) + 2 : n) * 0.0155 + 0.03; };

// ── map pages ───────────────────────────────────────────────────────
// With map pages on, each day's floor is a map of that day: models stand where the places are.
// The projection keeps true directions and compresses distance (r^0.5), so a 300 m walk in town
// and a 20 km drive both stay readable on one page.
let mapTrip: Trip | null = null;
export const setMapPages = (trip: Trip | null) => { mapTrip = trip; };
export const mapPages = () => mapTrip;
/** Paper craft look (preview: ?carta): paper-grain models with crisp edges, cut-card sea, paper trees and boats. */
let craftOn = false;
export const setCraft = (on: boolean) => { craftOn = on; };
export const craft = () => craftOn;

type LL = { lat: number; lng: number };
/** north: the direction of north on the page, as an angle from "away from the reader" (radians, clockwise) */
export interface MapFrame { proj(p: LL): [number, number]; center: LL; north: number }
const MAP_X = 0.37, MAP_D0 = 0.15, MAP_D1 = 0.66; // usable floor: |x| <= MAP_X, d in [MAP_D0, MAP_D1]
const kmBetween = (a: LL, b: LL) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

/** The day's map frame: centred on the base when the day starts from it, else on its stops. */
export function dayMapFrame(day: Day, trip: Trip): MapFrame {
  const pts: LL[] = day.stops.filter((s) => !s.enRoute);
  const nearBase = pts.some((p) => kmBetween(trip.base, p) < 5);
  const center = nearBase || !pts.length ? { lat: trip.base.lat, lng: trip.base.lng }
    : { lat: pts.reduce((a, p) => a + p.lat, 0) / pts.length, lng: pts.reduce((a, p) => a + p.lng, 0) / pts.length };
  const kx = Math.cos((center.lat * Math.PI) / 180);
  const local = (p: LL) => {
    const ex = (p.lng - center.lng) * 111.32 * kx, ny = (p.lat - center.lat) * 110.57; // km east / north
    const r = Math.hypot(ex, ny), k = r > 0 ? Math.sqrt(r) / r : 0;
    return [ex * k, ny * k] as const;
  };
  const raw = (pts.length ? pts : [center]).map(local).concat(nearBase ? [[0, 0] as const] : []);
  // The page is wide and shallow: turn the map so the day's places spread across it (main axis of the points
  // horizontal), keeping north on the far half of the page; a north arrow shows the turn. Round-ish days stay north-up.
  const mx = raw.reduce((a, p) => a + p[0], 0) / raw.length, my = raw.reduce((a, p) => a + p[1], 0) / raw.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of raw) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
  const axis = 0.5 * Math.atan2(2 * sxy, sxx - syy); // angle of the main axis from east
  const spread = Math.sqrt(((sxx - syy) ** 2) + 4 * sxy * sxy), aniso = (sxx + syy + spread) / Math.max(1e-9, sxx + syy - spread);
  let rot = aniso > 2.2 ? -axis : 0; // rotate the main axis onto east-west
  // keep north pointing away from the reader (rotated north vector must have a positive "up" component)
  if (Math.cos(rot) < 0) rot += Math.PI;
  const turn = ([x, y]: readonly [number, number]) => [x * Math.cos(rot) - y * Math.sin(rot), x * Math.sin(rot) + y * Math.cos(rot)] as const;
  const all = raw.map(turn);
  const x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0]));
  const y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
  const sc = Math.min((2 * MAP_X) / Math.max(x1 - x0, 0.6), (MAP_D1 - MAP_D0) / Math.max(y1 - y0, 0.6));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, dMid = (MAP_D0 + MAP_D1) / 2;
  // "up" on the map is toward the spine (far), "right" is to the right
  return {
    center,
    north: -rot,
    proj: (p) => { const [lx, ly] = turn(local(p)); return [(lx - cx) * sc, dMid - (ly - cy) * sc]; },
  };
}

/** Models at their places; neighbours step aside (a guide line on the page joins them back to their point). */
function dayMapLayout(day: Day, trip: Trip): StopSlot[] {
  const f = dayMapFrame(day, trip);
  const n = day.stops.length;
  const scale = n <= 3 ? 1.25 : n <= 5 ? 1.1 : 1;
  const w = FOOT * scale;
  const slots: StopSlot[] = day.stops.map((stop, index) => {
    if (stop.enRoute) {
      // beyond the page: stand at the edge toward the place
      // direction on the (turned) map from the page centre toward the far place
      const [fx, fd] = f.proj(stop), dMid = (MAP_D0 + MAP_D1) / 2;
      const len = Math.hypot(fx, fd - dMid) || 1;
      const x = Math.max(-MAP_X, Math.min(MAP_X, (fx / len) * MAP_X * 1.3));
      const d = Math.max(MAP_D0, Math.min(MAP_D1, dMid + ((fd - dMid) / len) * 0.4));
      return { stop, index, scale, x, d, edge: true };
    }
    const [x, d] = f.proj(stop);
    return { stop, index, scale, x, d, ax: x, ad: d };
  });
  for (const s of slots) s.ext = extentOf(day, s.index, scale, trip);
  // relax overlaps: models side by side need about a footprint between them, one behind the other needs depth
  const minX = w + 0.02, minD = 0.2;
  const [bx, bd] = f.proj(trip.base);
  for (let it = 0; it < 500; it++) {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = slots[i], b = slots[j];
      const ox = minX - Math.abs(a.x - b.x), od = minD - Math.abs(a.d - b.d);
      if (ox <= 0 || od <= 0) continue;
      moved = true;
      // push along the cheaper axis, splitting the move between the two
      if (ox * 1.2 < od) { const s = (a.x <= b.x ? -1 : 1) * (ox / 2 + 0.002); if (!a.edge) a.x += s; if (!b.edge) b.x -= s; }
      else { const s = (a.d <= b.d ? -1 : 1) * (od / 2 + 0.002); if (!a.edge) a.d += s; if (!b.edge) b.d -= s; }
    }
    // a model standing nearer the reader hides the floor behind it: the name printed in front of a model
    // further back must stay clear of it, so the two step apart sideways
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const fr = slots[i], bk = slots[j], gap = fr.d - bk.d;
      // the name's strip of floor (just in front of the model behind) against what the nearer model covers
      const top = bk.d + bk.ext!.front + 0.012;
      if (i === j || gap <= 0 || fr.d + fr.ext!.front < top || fr.d - fr.ext!.back - fr.ext!.h * HIDE > top + 0.07) continue;
      const half = nameWidth(bk.stop.name) / 2, nx = Math.max(-0.49 + half, Math.min(0.49 - half, bk.x + (bk.ext!.l + bk.ext!.r) / 2)); // the name stays on the page
      const ox = Math.min(nx + half, fr.x + fr.ext!.r + 0.015) - Math.max(nx - half, fr.x + fr.ext!.l - 0.015) - 0.02; // it can slide a little
      if (ox <= 0) continue;
      moved = true;
      const s = (fr.x + (fr.ext!.l + fr.ext!.r) / 2 >= nx ? 1 : -1) * Math.min(0.012, ox / 2);
      if (!fr.edge) fr.x += s; if (!bk.edge) bk.x -= s;
    }
    // the base is the page's fixed reference (a tall pennant marks it): no model may stand on it
    for (const s of slots) {
      const e = s.ext!;
      if (s.edge || bd < s.d - e.back - 0.03 || bd > s.d + e.front + 0.06) continue;
      const l = s.x + e.l - 0.03, r = s.x + e.r + 0.03;
      if (bx <= l || bx >= r) continue;
      moved = true;
      s.x += (bx - l < r - bx ? 1 : -1) * 0.01;
    }
    for (const s of slots) {
      if (!s.edge && s.ax != null && s.ad != null) { s.x += (s.ax - s.x) * 0.008; s.d += (s.ad - s.d) * 0.008; } // drift back toward the true point
      s.x = Math.max(-0.47 - s.ext!.l, Math.min(0.47 - s.ext!.r, Math.max(-MAP_X, Math.min(MAP_X, s.x))));
      s.d = Math.max(MAP_D0, Math.min(MAP_D1, s.d));
    }
    if (!moved && it > 20) break;
  }
  return slots;
}

/** Stops zig-zag from morning (left) to evening (right) across the floor (or stand on the day's map). */
export function dayLayout(day: Day): StopSlot[] {
  if (mapTrip) return dayMapLayout(day, mapTrip);
  const n = day.stops.length;
  const span = n <= 1 ? 0 : Math.min(0.78, 0.26 * (n - 1));
  const gap = n <= 1 ? 0.3 : span / (n - 1);
  const scale = Math.min(1.4, Math.max(1, (gap * 1.25) / FOOT));
  return day.stops.map((stop, index) => ({
    stop,
    index,
    scale,
    x: n === 1 ? 0 : -span / 2 + (span * index) / (n - 1),
    d: index % 2 === 0 ? 0.18 : 0.5, // two rows far enough apart in depth that tall models don't crowd
  }));
}

// Wall regions, in page units measured from the spine (y up).
export const WALL = {
  dial: { x: 0.31, y: 0.55, r: 0.125 },     // volvella / sky dial centre
  flap: { x: -0.47, y: 0.3, w: 0.42, h: 0.17 }, // tips flap (x,y = bottom-left)
};

// Spreads: 0 = endpaper map, 1..D = days, D+1 = pocket. Leaves = spreads + 1.
export const spreadCount = (trip: Trip) => trip.days.length + 2;
export const leafCount = (trip: Trip) => spreadCount(trip) + 1;
export type SpreadKind = { kind: 'endpaper' } | { kind: 'day'; day: Day; index: number } | { kind: 'pocket' };
export function spreadKind(trip: Trip, s: number): SpreadKind {
  if (s === 0) return { kind: 'endpaper' };
  if (s <= trip.days.length) return { kind: 'day', day: trip.days[s - 1], index: s - 1 };
  return { kind: 'pocket' };
}
