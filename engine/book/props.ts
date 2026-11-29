// Paper craft props (preview: ?carta): small cut-out trees on the land and boats on the sea,
// scattered where they hide nothing: away from the models, the day's routes, labels and the compass.
import type { Day, Trip } from '../types.ts';
import type { PanelDef } from '../popups/archetypes.ts';
import { dayLayout, dayMapFrame, E, FOOT, K, S } from './layout.ts';
import { baseMarks, daySea, drawPathOverlay, mapBoxes } from './art.ts';

export type PropKind = 'tree' | 'pine' | 'boat' | 'house' | 'flag';
export interface Prop { kind: PropKind; x: number; d: number; s: number; v: number }

const GREENS = ['#6FB386', '#8CC79B', '#5AA273', '#9BCF8A'];
const TREE = 'M44,100 L46,74 C34,78 18,74 14,62 C4,58 4,40 14,34 C12,20 26,10 38,14 C44,2 64,2 70,12 C84,10 96,22 90,36 C100,44 98,62 86,66 C80,76 64,78 54,74 L56,100 Z';
const CARDS = ['#EBD9BE', '#F2CDB6', '#CFE0EC', '#EFD9A0'];
const ROOFS = ['#E58A6E', '#7FB7B0', '#D9A441', '#C97B84'];
const PINE = 'M45,100 V86 H16 L36,58 H24 L50,0 L76,58 H64 L84,86 H55 V100 Z';

const CROWN = 'M50,6 C70,2 90,18 86,38 C98,50 86,70 66,66 C54,78 30,74 24,60 C6,56 6,32 22,24 C26,10 40,4 50,6 Z';
const darker = (hex: string, k: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('');

export const PROP_PANELS: Record<PropKind, (v: number) => PanelDef[]> = {
  // two cards: a darker crown on its trunk, a lighter one glued in front, lower and to one side
  tree: (v) => [
    { hinge: 'parallel', path: TREE, w: 0.34, h: 0.27, color: 1, hex: darker(GREENS[v % GREENS.length], 0.14) },
    { hinge: 'parallel', path: CROWN, w: 0.24, h: 0.2, dz: 0.007, dx: v % 2 ? 0.07 : -0.07, color: 1, hex: GREENS[(v + 1) % GREENS.length] },
  ],
  pine: (v) => [
    { hinge: 'parallel', path: PINE, w: 0.22, h: 0.33, color: 1, hex: darker(GREENS[(v + 2) % GREENS.length], 0.16) },
    { hinge: 'parallel', path: 'M50,14 L74,58 H62 L80,84 H20 L38,58 H26 Z', w: 0.2, h: 0.27, dz: 0.007, color: 1, hex: GREENS[(v + 2) % GREENS.length] },
  ],
  house: (v) => [
    { hinge: 'parallel', path: v % 2 ? 'M10,100 V46 L50,14 L90,46 V100 Z' : 'M8,100 V50 L26,22 H74 L92,50 V100 Z', w: 0.4, h: 0.21, color: 'paper', hex: CARDS[v % CARDS.length], deep: 0.3, roof: ROOFS[v % ROOFS.length],
      ink: 'M20,58 h14 v14 h-14 Z M66,58 h14 v14 h-14 Z M43,76 h14 v24 h-14 Z' },
  ],
  // the base's marker: a pennant on a pole
  flag: () => [{ hinge: 'parallel', path: 'M47,100 V2 H53 V4 L98,13 L53,22 V100 Z', w: 0.5, h: 0.84, color: 'accent', hex: '#F2673F' }], // taller than the buildings: seen from anywhere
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

export interface Park { x: number; d: number; r: number; seed: number }
const memo = new WeakMap<Day, { props: Prop[]; parks: Park[] }>();

/** The day's scenery: green park cards with groves of trees, little clusters of houses, boats on the sea. */
export function dayProps(day: Day, trip: Trip): { props: Prop[]; parks: Park[] } {
  const hit = memo.get(day);
  if (hit) return hit;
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
  const onPage = (x: number, d: number, m = 0.03) => Math.abs(x) < S / 2 - m && d > 0.05 && d < E - m;
  const free = (x: number, d: number) => onPage(x, d)
    && !slots.some((s) => Math.abs(x - s.x) < (FOOT * s.scale) / 2 + 0.045 && d > s.d - 0.13 && d < s.d + 0.12) // around a model
    && !nearRoute(x, d, 0.04)
    // printed text: not on it, nor just in front of it (a standing prop hides the floor behind it)
    && !boxes.some((b) => x > b.x0 - 0.025 && x < b.x1 + 0.025 && d > b.d0 - 0.02 && d < b.d1 + 0.085)
    && !(x < -S / 2 + 0.17 && d > E - 0.16); // the compass
  const dry = (x: number, d: number) => free(x, d) && !wet(x, d) && fromShore(x, d) > 0.035;
  /** How wide a circle of open land fits here (0 when the point itself is taken). */
  const room = (x: number, d: number) => {
    if (!dry(x, d)) return 0;
    let r = 0.025;
    for (; r < 0.11; r += 0.0125) for (let k = 0; k < 8; k++) if (!dry(x + Math.cos(k * 0.785) * r * 1.2, d + Math.sin(k * 0.785) * r * 0.8)) return r - 0.0125;
    return r;
  };

  const r = rng(day.date.split('-').reduce((a, n) => a * 31 + +n, 7));
  const props: Prop[] = [], parks: Park[] = [];
  // a park under every green stop
  for (const s of slots) if (/playground|tree|park/.test(s.stop.archetype)) parks.push({ x: s.x, d: s.d - 0.015, r: 0.105, seed: s.index });

  // open spots, widest first
  const spots: { x: number; d: number; r: number }[] = [];
  for (let d = 0.08; d < E - 0.05; d += 0.03) for (let x = -0.46; x <= 0.46; x += 0.03) { const w = room(x, d); if (w >= 0.035) spots.push({ x, d, r: w }); }
  spots.sort((a, b) => b.r - a.r || a.d - b.d);
  const taken: { x: number; d: number; r: number }[] = [];
  const far = (x: number, d: number, gap: number) => taken.every((t) => Math.hypot(t.x - x, t.d - d) > t.r + gap);
  let groves = 0, hamlets = 0;
  for (const sp of spots) {
    if (!far(sp.x, sp.d, sp.r + 0.02)) continue;
    const grove = hamlets >= groves || sp.r > 0.08;
    if (grove ? groves >= 4 : hamlets >= 4) continue;
    taken.push(sp);
    if (grove) {
      groves++;
      parks.push({ x: sp.x, d: sp.d, r: sp.r * 0.95, seed: r() * 6 });
      const n = sp.r > 0.07 ? 5 : sp.r > 0.05 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + r(), rr = n === 2 ? sp.r * 0.45 : k === 0 ? 0 : sp.r * 0.62;
        const x = sp.x + Math.cos(a) * rr * 1.2, d = sp.d + Math.sin(a) * rr * 0.75;
        if (dry(x, d)) props.push({ kind: r() < 0.3 ? 'pine' : 'tree', x, d, s: 0.8 + r() * 0.35, v: Math.floor(r() * 4) });
      }
    } else {
      hamlets++;
      const n = sp.r > 0.055 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const x = sp.x + (k - (n - 1) / 2) * 0.062 + (r() - 0.5) * 0.01, d = sp.d + (k % 2 ? 0.022 : -0.012);
        if (dry(x, d)) props.push({ kind: 'house', x, d, s: 0.62 + r() * 0.2, v: Math.floor(r() * 4) });
      }
      if (dry(sp.x - 0.07 - n * 0.02, sp.d + 0.02)) props.push({ kind: 'tree', x: sp.x - 0.07 - n * 0.02, d: sp.d + 0.02, s: 0.7, v: Math.floor(r() * 4) });
    }
  }
  // boats out at sea
  for (let k = 0, n = 0; k < 400 && n < 3; k++) {
    const x = (r() - 0.5) * 0.9, d = 0.1 + r() * (E - 0.2);
    if (wet(x, d) && fromShore(x, d) > 0.06 && free(x, d) && props.every((p) => p.kind !== 'boat' || Math.hypot(p.x - x, p.d - d) > 0.12)) { props.push({ kind: 'boat', x, d, s: 0.9 + r() * 0.3, v: n++ }); }
  }
  // a pennant stands on the base when it is on the page
  const bm = baseMarks.get(day);
  if (bm?.inside) props.push({ kind: 'flag', x: bm.x / K - S / 2, d: bm.y / K - 0.026, s: 1, v: 0 });
  const out = { props, parks };
  memo.set(day, out);
  return out;
}
