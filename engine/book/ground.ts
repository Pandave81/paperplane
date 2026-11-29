// Paper craft ground (preview: ?carta): the day's floor as stacked cards. A blue sheet for the sea,
// a beach card, the land card on top of it, and green park cards under the trees.
// Shapes are in the floor plane's own frame: x along the spine (centred), y toward the spine, z up.
import * as THREE from 'three';
import type { Day, Trip } from '../types.ts';
import { E, K, PX, S } from './layout.ts';
import { daySea } from './art.ts';
import { dayProps } from './props.ts';

type Pt = readonly [number, number];
export const LAND_TOP = 0.006, SAND_TOP = 0.003, PARK_TOP = 0.0085;
export interface GroundCard { kind: 'sea' | 'sand' | 'land' | 'park'; shape: THREE.Shape; z0: number; z1: number }

/** Sutherland-Hodgman: a polygon clipped to an axis-aligned box. */
function clip(poly: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[] {
  const edges: [(p: Pt) => boolean, (a: Pt, b: Pt) => Pt][] = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  let out = poly;
  for (const [inside, cut] of edges) {
    const src = out; out = [];
    src.forEach((p, i) => {
      const q = src[(i + 1) % src.length];
      if (inside(p)) { out.push(p); if (!inside(q)) out.push(cut(p, q)); }
      else if (inside(q)) out.push(cut(p, q));
    });
    if (!out.length) break;
  }
  // drop repeats
  return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.5; });
}

const toShape = (px: Pt[]) => new THREE.Shape(px.map(([x, y]) => new THREE.Vector2(x / K - S / 2, E / 2 - y / K)));

export function dayGround(day: Day, trip: Trip): GroundCard[] {
  const H = E * K, m = 0.002 * K;
  const page: Pt[] = [[0, 0], [PX, 0], [PX, H], [0, H]];
  const water = daySea(day, trip);
  const cards: GroundCard[] = [];
  const add = (kind: GroundCard['kind'], px: Pt[], z0: number, z1: number, inset = m) => {
    const c = clip(px, inset, inset, PX - inset, H - inset);
    if (c.length >= 3) cards.push({ kind, shape: toShape(c), z0, z1 });
  };
  if (water) {
    add('sea', page, 0, 0.0006, 0);
    add('sand', water.land(0.02 * K), 0.0004, SAND_TOP);
    add('land', water.land(), 0.0004, LAND_TOP);
  } else add('land', page, 0.0004, LAND_TOP);
  for (const p of dayProps(day, trip).parks) {
    const pts: Pt[] = [];
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2, r = p.r * (1 + 0.13 * Math.sin(3 * a + p.seed) + 0.07 * Math.sin(5 * a + p.seed * 2.3));
      pts.push([(p.x + S / 2 + Math.cos(a) * r * 1.25) * K, (p.d + Math.sin(a) * r * 0.8) * K]);
    }
    add('park', pts, LAND_TOP - 0.0005, PARK_TOP, 0.008 * K);
  }
  return cards;
}
