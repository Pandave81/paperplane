// Stop detail: the model detaches from the page, comes toward the camera and
// turns 180° to show the card glued on its back. A tap anywhere puts it back.
import * as THREE from 'three';
import type { Stop, Theme, Trip } from '../types.ts';
import type { StopRig } from '../popups/rig.ts';
import type { Stage } from '../core/stage.ts';
import { canvasTexture, paperMaterial } from '../materials/paper.ts';
import { easeOutBack, easeOutCubic, reducedMotion } from '../core/spring.ts';
import { fmtDayLong } from '../core/time.ts';

const CARD_W = 0.36, CARD_H = 0.5;

function drawDetail(stop: Stop, dayLabel: string, planB: boolean, t: Theme) {
  const W = 1024, H = Math.round((W * CARD_H) / CARD_W);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const css = getComputedStyle(document.documentElement);
  const display = css.getPropertyValue('--font-display') || 'serif', body = css.getPropertyValue('--font-body') || 'sans-serif';
  g.fillStyle = '#FBF9F3'; g.fillRect(0, 0, W, H);
  g.strokeStyle = t.palette.accent; g.lineWidth = 10; g.strokeRect(24, 24, W - 48, H - 48);
  const pad = 80; let y = 150;
  const wrap = (text: string, size: number, fam: string, weight: number, color: string, lh: number, max = 99) => {
    g.font = `${weight} ${size}px ${fam}`; g.fillStyle = color;
    const words = text.split(/\s+/); let line = ''; let n = 0;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (g.measureText(test).width > W - pad * 2 && line) { if (n < max) g.fillText(line, pad, y); y += lh; n++; line = w; } else line = test;
    }
    if (line && n < max) { g.fillText(line, pad, y); y += lh; }
  };
  const name = planB && stop.planB ? stop.planB.name : stop.name;
  const summary = planB && stop.planB ? stop.planB.summary : stop.summary;
  if (planB) wrap('Piano B', 40, body, 700, t.palette.accent, 60);
  wrap(name, 84, display, 700, t.palette.ink, 92, 3);
  y += 6;
  wrap(`${dayLabel}, ${stop.time.start}–${stop.time.end}`, 40, body, 500, t.palette.accent, 64);
  y += 14;
  wrap(summary, 44, body, 400, t.palette.ink, 58, 5);
  if (!planB && stop.details) { y += 18; wrap(stop.details, 36, body, 400, t.palette.ink, 48, Math.max(2, Math.floor((H - 260 - y) / 48))); }
  if (stop.booking?.notes) { y = Math.max(y + 10, H - 190); wrap(stop.booking.notes, 36, body, 700, t.palette.secondary[2], 46, 2); }
  return c;
}

export class DetailView {
  private group: THREE.Group | null = null;
  private rig: StopRig | null = null;
  private anim: { t: number; dir: 1 | -1 } | null = null;
  private start = { pos: new THREE.Vector3(), q: new THREE.Quaternion() };
  private card: THREE.Texture | null = null;
  onClosed: (() => void) | null = null;
  isOpen = false;
  readonly stage: Stage; readonly trip: Trip; readonly theme: Theme;

  constructor(stage: Stage, trip: Trip, theme: Theme) {
    this.stage = stage; this.trip = trip; this.theme = theme;
  }

  open(rig: StopRig, dayDate: string) {
    if (this.group) return;
    this.isOpen = true;
    const planB = rig.swap.target > 0.5;
    const panels = planB ? rig.planB : rig.main;
    const pivot = new THREE.Vector3();
    const box = new THREE.Box3();
    for (const p of panels) box.expandByObject(p.mesh);
    box.getCenter(pivot);
    this.start.pos.copy(pivot);
    this.start.q.identity();

    const g = new THREE.Group();
    g.position.copy(pivot);
    const inv = new THREE.Matrix4().compose(pivot, this.start.q, new THREE.Vector3(1, 1, 1)).invert();
    for (const p of panels) {
      const m = new THREE.Mesh(p.mesh.geometry, p.mesh.material);
      p.mesh.updateWorldMatrix(true, false);
      new THREE.Matrix4().multiplyMatrices(inv, p.mesh.matrixWorld).decompose(m.position, m.quaternion, m.scale);
      m.castShadow = true;
      g.add(m);
    }
    this.card = canvasTexture(drawDetail(rig.stop, fmtDayLong(dayDate, this.trip.timezone), planB, this.theme), 8);
    const card = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H), paperMaterial({ map: this.card, grain: this.theme.paper.grain }));
    card.rotation.y = Math.PI;
    // glued behind the rearmost panel of the model
    const depth = box.getSize(new THREE.Vector3()).z;
    card.position.z = -depth / 2 - 0.012;
    g.add(card);
    this.stage.scene.add(g);
    this.group = g;
    this.rig = rig;
    rig.group.visible = false;
    this.anim = { t: 0, dir: 1 };
    this.run();
  }

  close() {
    if (!this.group || !this.anim) return;
    this.anim.dir = -1;
    this.run();
  }

  private endPose(pos: THREE.Vector3, q: THREE.Quaternion) {
    const cam = this.stage.camera;
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect);
    const vHalf = THREE.MathUtils.degToRad(cam.fov / 2);
    const dist = Math.max(CARD_W / (0.9 * 2 * Math.tan(hHalf)), CARD_H / (0.72 * 2 * Math.tan(vHalf)));
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    pos.copy(cam.position).addScaledVector(fwd, dist).addScaledVector(up, CARD_H * 0.06);
    q.copy(cam.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
  }

  private running = false;
  private run() {
    if (this.running) return;
    this.running = true;
    const endPos = new THREE.Vector3(), endQ = new THREE.Quaternion();
    const dur = reducedMotion() ? 0.2 : 0.55;
    this.stage.animate((dt) => {
      const a = this.anim!, g = this.group!;
      a.t = THREE.MathUtils.clamp(a.t + (a.dir * dt) / dur, 0, 1);
      this.endPose(endPos, endQ);
      const k = reducedMotion() ? a.t : a.dir > 0 ? easeOutBack(a.t, 1.4) : easeOutCubic(a.t);
      g.position.lerpVectors(this.start.pos, endPos, k);
      g.quaternion.slerpQuaternions(this.start.q, endQ, THREE.MathUtils.clamp(k, 0, 1.05));
      const done = a.dir > 0 ? a.t >= 1 : a.t <= 0;
      if (done) {
        this.running = false;
        if (a.dir < 0) this.teardown();
        return false;
      }
      return true;
    });
  }

  private teardown() {
    if (this.rig) this.rig.group.visible = true;
    this.group?.traverse((o) => { if (o !== this.group && (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry instanceof THREE.PlaneGeometry) { (o as THREE.Mesh).geometry.dispose(); ((o as THREE.Mesh).material as THREE.Material).dispose(); } });
    this.card?.dispose();
    this.group?.removeFromParent();
    this.group = null; this.rig = null; this.anim = null; this.card = null;
    this.isOpen = false;
    this.stage.invalidate();
    this.onClosed?.();
  }
}
