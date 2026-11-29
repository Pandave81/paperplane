// Inside back cover: a paper pocket holding one card per booking. Pull a card
// up (or tap it) to take it out; the overlay then shows it full size.
import * as THREE from 'three';
import type { Stop, Theme, Trip } from '../types.ts';
import { drawCard, drawDioramaCard, drawDioramaPocket, drawPocket } from '../book/art.ts';
import { S } from '../book/layout.ts';
import { canvasTexture, paperMaterial } from '../materials/paper.ts';
import { Spring, reducedMotion } from '../core/spring.ts';
import { fmtDayLong } from '../core/time.ts';
import type { DragHandler, SpreadRig } from '../book/Book.ts';
import type { Interactive } from './day.ts';

const X = new THREE.Vector3(1, 0, 0);
const PW = S * 0.84, PH = 0.26, PY = 0.04;   // pocket size / bottom on the wall
const CW = 0.17, CH = 0.11;

export const bookings = (trip: Trip) =>
  trip.days.flatMap((d) => d.stops.filter((s) => s.booking?.required || s.booking?.url).map((s) => ({ day: d, stop: s })));

export class PocketSpread implements SpreadRig {
  readonly group = new THREE.Group();
  private pocket: THREE.Mesh;
  private cards: { mesh: THREE.Mesh; lift: Spring; x: number; stop: Stop }[] = [];
  private tex: THREE.Texture[] = [];

  constructor(trip: Trip, t: Theme, poke: () => void, onCard: (stop: Stop) => void) {
    const ptex = canvasTexture(t.look ? drawDioramaPocket(PW, PH) : drawPocket(t, PW, PH)); this.tex.push(ptex);
    this.pocket = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH).translate(0, PH / 2, 0), paperMaterial({ map: ptex, grain: t.paper.grain }));
    this.pocket.castShadow = true;
    this.group.add(this.pocket);
    const list = bookings(trip);
    const n = list.length;
    list.forEach(({ day, stop }, i) => {
      const lines = { title: stop.name, when: `${fmtDayLong(day.date, trip.timezone)}, ${stop.time.start}`, notes: stop.booking?.notes ?? '' };
      const ctex = canvasTexture(t.look ? drawDioramaCard(lines, t) : drawCard(lines, t)); this.tex.push(ctex);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CW, CH).translate(0, CH / 2, 0), paperMaterial({ map: ctex, grain: t.paper.grain }));
      mesh.castShadow = true;
      const x = n === 1 ? 0 : -PW / 2 + CW / 2 + 0.02 + ((PW - CW - 0.04) * i) / (n - 1);
      const card = { mesh, lift: new Spring(0, 12, 0.75), x, stop };
      mesh.userData.hit = {
        type: 'card', label: `Prenotazione: ${stop.name}`,
        tap: () => { card.lift.target = 1; poke(); setTimeout(() => onCard(stop), reducedMotion() ? 0 : 260); },
        drag: (): DragHandler => ({
          move: (_dx, dy) => { card.lift.snap(THREE.MathUtils.clamp(-dy / 120, 0, 1.2)); poke(); },
          end: () => { const out = card.lift.value > 0.45; card.lift.target = out ? 1 : 0; poke(); if (out) { navigator.vibrate?.(8); onCard(stop); } },
        }),
      } satisfies Interactive;
      this.cards.push(card);
      this.group.add(mesh);
    });
  }

  /** Slide every card back into the pocket (after the overlay closes). */
  reset() { for (const c of this.cards) c.lift.target = 0; }

  private f = new THREE.Vector3();
  pose(_a: THREE.Vector3, b: THREE.Vector3, _qA: THREE.Quaternion, qB: THREE.Quaternion, _theta: number, _tm: number, dt: number): boolean {
    let moving = false;
    const front = this.f.set(0, 0, 1).applyQuaternion(qB);
    this.pocket.position.copy(b).multiplyScalar(PY).addScaledVector(front, 0.004);
    this.pocket.quaternion.copy(qB);
    this.cards.forEach((c, i) => {
      if (!reducedMotion()) moving = c.lift.step(dt) || moving; else c.lift.snap(c.lift.target);
      const y = PY + PH - CH * 0.55 + c.lift.value * 0.12 + (i % 2) * 0.012;
      c.mesh.position.copy(b).multiplyScalar(y).addScaledVector(X, c.x).addScaledVector(front, 0.002 + i * 0.0003);
      c.mesh.quaternion.copy(qB);
    });
    return moving;
  }

  dispose() {
    for (const t of this.tex) t.dispose();
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  }
}
