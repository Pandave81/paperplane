// Time of day for the diorama look. The scene shows one moment (minutes
// from midnight, destination time); it springs toward a target moment and
// blends the theme's four palettes: morning, noon, golden hour, night.
import * as THREE from 'three';
import type { Look, Moment } from '../types.ts';
import { Spring, reducedMotion } from './spring.ts';

// keyframes in hours; outside them the nearest palette holds
const KEYS: [number, keyof NonNullable<Look['moments']>][] = [
  [6.5, 'night'], [8.5, 'morning'], [12.5, 'noon'], [15.75, 'golden'], [17.5, 'night'],
];

export interface Resolved {
  skyTop: THREE.Color; skyBottom: THREE.Color; sun: THREE.Color;
  groundNear: THREE.Color; groundFar: THREE.Color;
  hills: [THREE.Color, THREE.Color]; sea: THREE.Color;
  light: THREE.Color; fillSky: THREE.Color; fillGround: THREE.Color;
  /** 0 day … 1 night: stars, moon, lit windows */
  night: number;
  /** sun (or moon) position on the sky page, 0..1 from left / from bottom */
  sunX: number; sunY: number;
  /** key light direction (world) and strength */
  lightPos: THREE.Vector3; lightIntensity: number; ambient: number; hemi: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

export class TimeOfDay {
  readonly minutes = new Spring(16 * 60, 5, 1);
  readonly state: Resolved;
  private moments: Record<string, Moment>;

  constructor(look: Look) {
    const base: Moment = { sky: look.sky, sun: look.sun, ground: look.ground, hills: look.hills, sea: look.sea, light: look.light, fill: look.fill };
    this.moments = look.moments ?? { morning: base, noon: base, golden: base, night: base };
    const c = () => new THREE.Color();
    this.state = {
      skyTop: c(), skyBottom: c(), sun: c(), groundNear: c(), groundFar: c(), hills: [c(), c()], sea: c(),
      light: c(), fillSky: c(), fillGround: c(), night: 0, sunX: 0.7, sunY: 0.7,
      lightPos: new THREE.Vector3(), lightIntensity: 2.6, ambient: 0.55, hemi: 1.1,
    };
    this.resolve();
  }

  /** Move the scene toward a moment (minutes from midnight). */
  target(min: number) {
    this.minutes.target = min;
    if (reducedMotion()) this.minutes.snap(min);
  }

  /** Advance the transition; returns true while it is still moving. */
  step(dt: number): boolean {
    const moving = this.minutes.step(dt);
    this.resolve();
    return moving;
  }

  private resolve() {
    const h = THREE.MathUtils.clamp(this.minutes.value / 60, 0, 24);
    let i = KEYS.findIndex(([k]) => k > h);
    let a: Moment, b: Moment, t: number;
    if (i <= 0) { a = b = this.moments[i === 0 ? KEYS[0][1] : KEYS[KEYS.length - 1][1]]; t = 0; }
    else {
      const [h0, n0] = KEYS[i - 1], [h1, n1] = KEYS[i];
      a = this.moments[n0]; b = this.moments[n1]; t = smooth((h - h0) / (h1 - h0));
    }
    const s = this.state;
    const mix = (out: THREE.Color, x: string, y: string) => out.set(x).lerp(new THREE.Color(y), t);
    mix(s.skyTop, a.sky[0], b.sky[0]); mix(s.skyBottom, a.sky[1], b.sky[1]); mix(s.sun, a.sun, b.sun);
    mix(s.groundNear, a.ground[0], b.ground[0]); mix(s.groundFar, a.ground[1], b.ground[1]);
    mix(s.hills[0], a.hills[0], b.hills[0]); mix(s.hills[1], a.hills[1], b.hills[1]); mix(s.sea, a.sea, b.sea);
    mix(s.light, a.light, b.light); mix(s.fillSky, a.fill[0], b.fill[0]); mix(s.fillGround, a.fill[1], b.fill[1]);

    // night factor: winter dusk — fades in from 16:45 (sunset ~16:35), out before 7:30
    s.night = h >= 16.75 ? smooth(THREE.MathUtils.clamp((h - 16.75) / 0.9, 0, 1)) : h <= 7.5 ? smooth(THREE.MathUtils.clamp((7.5 - h) / 1.0, 0, 1)) : 0;
    // sun arc 7:00 → 18:00 across the sky, moon arc in the evening on the right
    const day = THREE.MathUtils.clamp((h - 7) / 11, 0, 1);
    const sunX = 0.12 + 0.76 * day, sunY = 0.42 + 0.4 * Math.sin(Math.PI * day);
    s.sunX = THREE.MathUtils.lerp(sunX, 0.74, s.night);
    s.sunY = THREE.MathUtils.lerp(sunY, 0.74, s.night);
    // key light follows the sun: from the left in the morning, the right late in the day
    const ang = Math.PI * (0.16 + 0.68 * day);
    s.lightPos.set(-Math.cos(ang) * 2.0, 1.0 + Math.sin(ang) * 1.6, 1.7)
      .lerp(new THREE.Vector3(1.2, 2.2, 1.4), s.night);
    s.lightIntensity = THREE.MathUtils.lerp(2.6, 0.9, s.night);
    s.ambient = THREE.MathUtils.lerp(0.55, 0.3, s.night);
    s.hemi = THREE.MathUtils.lerp(1.1, 0.9, s.night);
  }
}
