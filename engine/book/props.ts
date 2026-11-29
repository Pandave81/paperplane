// Paper craft props (preview: ?carta): small cut-out trees on the land and boats on the sea,
// scattered where they hide nothing: away from the models, the day's routes, labels and the compass.
import type { Day, Trip } from '../types.ts';
import type { PanelDef } from '../popups/archetypes.ts';
import { dayLayout, dayMapFrame, E, FOOT, K, S } from './layout.ts';
import { daySea, drawPathOverlay, mapBoxes } from './art.ts';

export type PropKind = 'tree' | 'pine' | 'boat' | 'house';
export interface Prop { kind: PropKind; x: number; d: number; s: number; v: number }

const GREENS = ['#6FB386', '#8CC79B', '#5AA273', '#9BCF8A'];
const TREE = 'M44,100 L46,74 C34,78 18,74 14,62 C4,58 4,40 14,34 C12,20 26,10 38,14 C44,2 64,2 70,12 C84,10 96,22 90,36 C100,44 98,62 86,66 C80,76 64,78 54,74 L56,100 Z';
const CARDS = ['#EBD9BE', '#F2CDB6', '#CFE0EC', '#EFD9A0'];
const ROOFS = ['#E58A6E', '#7FB7B0', '#D9A441', '#C97B84'];
const PINE = 'M45,100 V86 H16 L36,58 H24 L50,0 L76,58 H64 L84,86 H55 V100 Z';

export const PROP_PANELS: Record<PropKind, (v: number) => PanelDef[]> = {
  tree: (v) => [{ hinge: 'parallel', path: TREE, w: 0.3, h: 0.22, color: 1, hex: GREENS[v % GREENS.length] }],
  pine: (v) => [{ hinge: 'parallel', path: PINE, w: 0.2, h: 0.3, color: 1, hex: GREENS[(v + 2) % GREENS.length] }],
  house: (v) => [
    { hinge: 'parallel', path: 'M10,100 V42 H90 V100 Z', w: 0.36, h: 0.2, color: 'paper', hex: CARDS[v % CARDS.length],
      ink: 'M20,54 h14 v16 h-14 Z M43,54 h14 v16 h-14 Z M66,54 h14 v16 h-14 Z M43,78 h14 v22 h-14 Z' },
    // the roof: a second card glued in front of the wall's top (it floats in its box, no base on the floor)
    { hinge: 'parallel', path: v % 2 ? 'M2,46 L16,10 H84 L98,46 Z' : 'M2,46 L50,6 L98,46 Z', w: 0.36, h: 0.2, dz: 0.004, color: 'accent', hex: ROOFS[v % ROOFS.length] },
  ],
  boat: (v) => [
    { hinge: 'parallel', path: 'M50,0 V76 H92 Z M44,12 V76 H12 Z', w: 0.3, h: 0.3, color: 'paper', hex: '#FFFFFF' },
    { hinge: 'parallel', path: 'M0,0 H100 L84,100 H16 Z', w: 0.36, h: 0.06, dz: 0.004, color: 'accent', hex: v % 2 ? '#E0574F' : '#2F5DA8' },
  ],
};

/** Deterministic per day, so the same page always grows the same trees. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const u = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
};

export function dayProps(day: Day, trip: Trip): Prop[] {
  const f = dayMapFrame(day, trip);
  const slots = dayLayout(day);
  const water = daySea(day, trip);
  const probe = document.createElement('canvas').getContext('2d')!;
  const wet = (x: number, d: number) => !!water && probe.isPointInPath(water.sea, (x + S / 2) * K, d * K);
  // the day's routes in floor units
  const lines: [number, number][][] = slots.map((s, i) => {
    const next = slots[i + 1], leg = s.stop.legToNext;
    if (!next || !leg) return [];
    const mid = leg.path && !s.edge ? leg.path.slice(1, -1).map(([lat, lng]) => f.proj({ lat, lng })) : [];
    return [[s.x, s.d], ...mid, [next.x, next.d]];
  });
  const nearRoute = (x: number, d: number, r: number) => lines.some((l) => l.some((p, k) => k > 0 && segDist(x, d, l[k - 1][0], l[k - 1][1], p[0], p[1]) < r));
  if (!mapBoxes.has(day)) drawPathOverlay(day); // the printed text decides where props may stand
  const boxes = (mapBoxes.get(day) ?? []).map((b) => ({ x0: b.x0 / K - S / 2, x1: b.x1 / K - S / 2, d0: b.y0 / K, d1: b.y1 / K }));
  const shore = water?.shore.map(([px, py]) => [px / K - S / 2, py / K] as const) ?? [];
  const fromShore = (x: number, d: number) => shore.reduce((m, p) => Math.min(m, Math.hypot(p[0] - x, p[1] - d)), Infinity);
  const free = (x: number, d: number) =>
    !slots.some((s) => Math.abs(x - s.x) < (FOOT * s.scale) / 2 + 0.04 && d > s.d - 0.1 && d < s.d + 0.12) // around a model
    && !nearRoute(x, d, 0.05)
    // printed text: not on it, nor just in front of it (a standing prop hides the floor behind it)
    && !boxes.some((b) => x > b.x0 - 0.03 && x < b.x1 + 0.03 && d > b.d0 - 0.02 && d < b.d1 + 0.08)
    && !(x < -S / 2 + 0.17 && d > E - 0.16); // the compass

  const r = rng(day.date.split('-').reduce((a, n) => a * 31 + +n, 7));
  const out: Prop[] = [];
  const step = 0.075;
  for (let d = 0.06; d < E - 0.05; d += step) {
    for (let x = -0.46; x < 0.46; x += step) {
      const jx = x + (r() - 0.5) * step * 0.8, jd = d + (r() - 0.5) * step * 0.8;
      const roll = r();
      if (wet(jx, jd)) {
        if (out.filter((p) => p.kind === 'boat').length < 2 && roll < 0.12 && fromShore(jx, jd) > 0.07 && free(jx, jd)) out.push({ kind: 'boat', x: jx, d: jd, s: 0.9 + r() * 0.3, v: out.length });
        continue;
      }
      if (roll < 0.55 || !free(jx, jd) || fromShore(jx, jd) < 0.03) continue;
      if (out.some((p) => Math.hypot(p.x - jx, p.d - jd) < 0.05)) continue;
      const nearStop = slots.some((s) => Math.hypot(s.x - jx, s.d - jd) < 0.2);
      const pick = r(), v = Math.floor(r() * 4);
      if (nearStop && pick < 0.45) out.push({ kind: 'house', x: jx, d: jd, s: 0.7 + r() * 0.25, v });
      else out.push({ kind: pick > 0.8 ? 'pine' : 'tree', x: jx, d: jd, s: 0.65 + r() * 0.3, v });
    }
  }
  return out.slice(0, 18);
}
