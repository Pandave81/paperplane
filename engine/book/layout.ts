// Page geometry and the shared layout used by both the printed art and the
// pop-up rig, so a stop's label always sits under its model.
import type { Day, Stop, Trip } from '../types.ts';

export const S = 1.0;        // spine length (page width on mobile), world units
export const E = 0.78;       // page extent from the spine
export const FOOT = 0.16;    // a stop's footprint width
export const PX = 1536;      // canvas pixels across S
export const K = PX / S;     // pixels per world unit

/** scale: models grow when a day has few stops (more room each), never shrink below 1 */
export interface StopSlot { stop: Stop; index: number; x: number; d: number; scale: number }

/** Stops zig-zag from morning (left) to evening (right) across the floor. */
export function dayLayout(day: Day): StopSlot[] {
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
