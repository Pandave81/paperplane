// Everything on a day spread besides the printed pages: the stop pop-ups,
// the plan-B pull-tabs, the volvella (time dial) with the weather piece,
// the tips flap and the "next stop" halo. Each mechanism is a hit target
// with a tap and a drag behaviour, so gestures and taps do the same thing.
import * as THREE from 'three';
import type { Day, Stop, Theme } from '../types.ts';
import { DayPopups, type StopRig } from '../popups/rig.ts';
import { drawDial, drawFlap, drawSky, drawTab, type Sky } from '../book/art.ts';
import { craft, mapPages, E, K, S, WALL } from '../book/layout.ts';
const CARD = new THREE.Color('#F1EFEA'); // paper craft floor: pale card
import { canvasTexture, paperMaterial } from '../materials/paper.ts';
import { Spring, reducedMotion } from '../core/spring.ts';
import { store } from '../core/store.ts';
import { toMin } from '../core/time.ts';
import type { DragHandler, SpreadRig } from '../book/Book.ts';
import type { TimeOfDay } from '../core/tod.ts';
import { applySky, skyMaterial } from '../materials/sky.ts';
import { drawPathOverlay, nameBoxes } from '../book/art.ts';

const X = new THREE.Vector3(1, 0, 0);
const RX_PI = new THREE.Quaternion().setFromAxisAngle(X, Math.PI);

export interface Interactive { type: string; tap?: () => void; drag?: (i: THREE.Intersection) => DragHandler | null; label: string }

export interface DayContext {
  theme: Theme;
  camera: THREE.Camera;
  canvas: HTMLCanvasElement;
  rainAt: (stop: Stop) => number | null;   // max precipitation probability in the stop's slot
  sky: Sky;
  poke: () => void;                         // ask the book to animate
  onStopTap: (rig: StopRig) => void;
  tod?: TimeOfDay;                                   // diorama time of day
  floorMat?: () => THREE.MeshStandardMaterial | null; // the ground page, tinted live
}

const buzz = () => navigator.vibrate?.(8);

class Tab {
  readonly mesh: THREE.Mesh;
  readonly ext: Spring;
  rest: number;
  readonly rig: StopRig;
  constructor(rig: StopRig, tex: THREE.Texture, t: Theme, rainy: boolean, ctx: DayContext) {
    this.rig = rig;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.08), paperMaterial({ map: tex, grain: t.paper.grain }));
    this.mesh.castShadow = true;
    this.rest = rainy ? 0.35 : 0;
    this.ext = new Spring(this.rest, 12, 0.7);
    if (rainy && !reducedMotion()) { this.ext.velocity = 4; } // blink once when the page opens
    const toggle = () => {
      const on = rig.swap.target < 0.5;
      rig.swap.target = on ? 1 : 0;
      this.ext.target = on ? 1 : this.rest;
      buzz(); ctx.poke();
    };
    const self = this;
    this.mesh.userData.hit = {
      type: 'tab', label: `Mostra piano B per ${rig.stop.name}`, tap: toggle,
      drag: (): DragHandler => {
        const startExt = self.ext.value;
        const px = ctx.canvas.clientHeight * 0.12;
        return {
          move(_dx, dy) {
            const e = THREE.MathUtils.clamp(startExt + dy / px, 0, 1.15);
            self.ext.snap(e); rig.swap.target = THREE.MathUtils.clamp((e - 0.2) / 0.7, 0, 1); ctx.poke();
          },
          end(_vx, vy) {
            const on = self.ext.value + vy / px * 0.15 > 0.6;
            if (on !== rig.swap.target > 0.5) buzz();
            rig.swap.target = on ? 1 : 0; self.ext.target = on ? 1 : self.rest; ctx.poke();
          },
        };
      },
    } satisfies Interactive;
  }
}

export class DaySpread implements SpreadRig {
  readonly group = new THREE.Group();
  readonly popups: DayPopups;
  private tabs: Tab[] = [];
  private dial: THREE.Mesh;
  private sky: THREE.Mesh;
  private flap: THREE.Mesh;
  private flapOpen = new Spring(0, 11, 0.72);
  private halo: THREE.Mesh;
  private pin: THREE.Mesh | null = null; // map pages: a paper marker above the active model
  private haloFor = -1; // map pages: the stop index the name plate was cut for
  private pulseT = 0;
  private textures: THREE.Texture[] = [];
  private unsub: () => void;
  private lastActive: StopRig | null = null;
  private skyPanel: THREE.Mesh | null = null;
  private pathOverlay: THREE.Mesh | null = null;
  private windows: THREE.MeshStandardMaterial[] = [];

  readonly day: Day; readonly dayIndex: number; readonly ctx: DayContext;

  constructor(day: Day, dayIndex: number, ctx: DayContext) {
    this.day = day; this.dayIndex = dayIndex; this.ctx = ctx;
    const t = ctx.theme;
    this.popups = new DayPopups(day, dayIndex, t);
    this.group.add(this.popups.group);
    for (const r of this.popups.rigs) {
      // every pickable piece of the model, the invisible hit card behind see-through models included
      const hit = { type: 'stop', label: r.stop.name, tap: () => ctx.onStopTap(r) } satisfies Interactive;
      r.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.hit) o.userData.hit = hit; });
    }

    // plan-B tabs
    const tabTex = canvasTexture(drawTab(t)); this.textures.push(tabTex);
    for (const r of this.popups.rigs) {
      if (!r.stop.planB) continue;
      const rain = ctx.rainAt(r.stop);
      const tab = new Tab(r, tabTex, t, !r.stop.indoor && rain != null && rain >= 60, ctx);
      this.tabs.push(tab);
      this.group.add(tab.mesh);
    }

    // volvella + weather piece
    const dialTex = canvasTexture(drawDial(t), 8); this.textures.push(dialTex);
    this.dial = new THREE.Mesh(new THREE.CircleGeometry(WALL.dial.r, 64), paperMaterial({ map: dialTex, grain: t.paper.grain }));
    this.dial.castShadow = true;
    const skyTex = canvasTexture(drawSky(ctx.sky, t)); this.textures.push(skyTex);
    const skyMat = paperMaterial({ map: skyTex, grain: t.paper.grain });
    skyMat.alphaTest = 0.5; skyMat.transparent = false;
    this.sky = new THREE.Mesh(new THREE.CircleGeometry(WALL.dial.r * 0.62, 40), skyMat);
    this.sky.castShadow = true;
    const dialHit: Interactive = {
      type: 'dial', label: 'Ruota per cambiare ora',
      tap: () => {},
      drag: () => this.dialDrag(),
    };
    this.dial.userData.hit = dialHit;
    this.sky.userData.hit = dialHit;
    this.group.add(this.dial, this.sky);

    // tips flap (hinged on its top edge)
    const f = WALL.flap;
    const flapTex = canvasTexture(drawFlap(t, f.w, f.h)); this.textures.push(flapTex);
    const flapGeo = new THREE.PlaneGeometry(f.w, f.h).translate(f.w / 2, -f.h / 2, 0);
    this.flap = new THREE.Mesh(flapGeo, paperMaterial({ map: flapTex, grain: t.paper.grain }));
    this.flap.castShadow = true;
    const flapBack = new THREE.Mesh(flapGeo, paperMaterial({ color: '#FBF9F3', grain: t.paper.grain, side: THREE.BackSide }));
    this.flap.add(flapBack);
    const toggleFlap = () => { this.flapOpen.target = this.flapOpen.target > 0.5 ? 0 : 1; buzz(); ctx.poke(); };
    this.flap.userData.hit = {
      type: 'flap', label: 'Consigli del giorno', tap: toggleFlap,
      drag: (): DragHandler => {
        const start = this.flapOpen.value, px = ctx.canvas.clientHeight * 0.2;
        return {
          move: (_dx, dy) => { this.flapOpen.snap(THREE.MathUtils.clamp(start - dy / px, 0, 1.1)); ctx.poke(); },
          end: (_vx, vy) => { const open = this.flapOpen.value - vy / px * 0.15 > 0.4; if (open !== start > 0.5) buzz(); this.flapOpen.target = open ? 1 : 0; ctx.poke(); },
        };
      },
    } satisfies Interactive;
    if (!day.tips?.length) this.flap.visible = false;
    else this.group.add(this.flap);

    // Diorama look: time, weather and tips live in the UI, not on the wall.
    if (t.look) {
      this.dial.visible = false; this.sky.visible = false; this.flap.visible = false;
      for (const tab of this.tabs) tab.mesh.visible = false; // plan B lives in the panel
    }

    // halo under the selected / next / active stop. Diorama: ~1.3× the footprint, warm, and drawn
    // over everything so the model standing in it (or one in front) can't hide it.
    this.halo = new THREE.Mesh(
      t.look ? new THREE.RingGeometry(0.086, 0.104, 64) : new THREE.RingGeometry(0.055, 0.07, 48),
      new THREE.MeshBasicMaterial({ color: t.look ? '#FFB48A' : t.palette.accent, transparent: true, opacity: t.look ? 0.85 : 0.7, depthWrite: false, depthTest: !t.look }),
    );
    if (t.look) this.halo.renderOrder = 10;
    if (mapPages()) {
      // map pages: no ring around the model. A warm plate lights the stop's name on the floor (under the printed map)
      // and a small paper marker stands above the model.
      const m = this.halo.material as THREE.MeshBasicMaterial;
      m.depthTest = true; m.opacity = 0.95; this.halo.renderOrder = -1;
      const tri = new THREE.Shape(); tri.moveTo(-0.017, 0.03); tri.lineTo(0.017, 0.03); tri.lineTo(0, 0); tri.closePath();
      this.pin = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.006, bevelEnabled: false }).translate(0, 0, -0.003),
        new THREE.MeshStandardMaterial({ color: '#FF8E6B', roughness: 0.85 }));
      this.pin.castShadow = true; this.pin.visible = false;
      this.group.add(this.pin);
    }
    this.halo.visible = false;
    this.group.add(this.halo);

    // time of day: a live sky on the wall, the path on its own layer over a tinted ground
    if (ctx.tod) {
      this.skyPanel = new THREE.Mesh(new THREE.PlaneGeometry(S, E).translate(0, E / 2, 0), skyMaterial(S / E));
      const pathTex = canvasTexture(drawPathOverlay(day, t), 8); this.textures.push(pathTex);
      this.pathOverlay = new THREE.Mesh(new THREE.PlaneGeometry(S, E), new THREE.MeshBasicMaterial({ map: pathTex, transparent: true, depthWrite: false }));
      this.group.add(this.skyPanel, this.pathOverlay);
      this.popups.group.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m?.name === 'window') this.windows.push(m);
      });
    }

    this.unsub = store.on(() => ctx.poke());
  }

  /** The stop whose slot contains the dial time, else the next one coming. */
  activeRig(): StopRig | null {
    const m = store.minutes;
    const rigs = this.popups.rigs;
    const byFocus = store.focusStopId ? rigs.find((r) => r.stop.id === store.focusStopId) : null;
    if (byFocus) return byFocus;
    const bySel = store.selectedStopId ? rigs.find((r) => r.stop.id === store.selectedStopId) : null;
    if (bySel) return bySel;
    const byNext = store.nextStopId && !store.manualTime ? rigs.find((r) => r.stop.id === store.nextStopId) : null;
    if (byNext) return byNext;
    return rigs.find((r) => m >= toMin(r.stop.time.start) && m < toMin(r.stop.time.end)) ?? null;
  }

  private dialDrag(): DragHandler {
    // angle of the pointer around the dial centre, in screen space
    const c = this.dial.getWorldPosition(new THREE.Vector3()).project(this.ctx.camera);
    const rect = this.ctx.canvas.getBoundingClientRect();
    const cx = rect.left + (c.x + 1) / 2 * rect.width, cy = rect.top + (1 - c.y) / 2 * rect.height;
    let startAng: number | null = null, startMin = store.minutes, last = store.minutes;
    return {
      move: (_dx, _dy, x, y) => {
        const ang = Math.atan2(y - cy, x - cx);
        if (startAng == null) { startAng = ang; startMin = store.minutes; return; }
        let d = ang - startAng;
        if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
        // turning the disc clockwise brings earlier hours to the pointer: time goes back
        const m = startMin - (d / (Math.PI * 2)) * 1440;
        const snapped = Math.round(m / 15) * 15;
        if (Math.floor(snapped / 60) !== Math.floor(last / 60)) navigator.vibrate?.(4);
        last = snapped;
        store.manualTime = true;
        store.setMinutes(snapped);
      },
      end: () => {},
    };
  }

  private fa = new THREE.Vector3(); private fb = new THREE.Vector3(); private q = new THREE.Quaternion();

  pose(a: THREE.Vector3, b: THREE.Vector3, qA: THREE.Quaternion, qB: THREE.Quaternion, theta: number, thetaMax: number, dt: number): boolean {
    let moving = this.popups.pose(a, b, qA, qB, theta, thetaMax, dt);
    const up = this.fa.set(0, 0, -1).applyQuaternion(qA);      // floor's printed side
    const front = this.fb.set(0, 0, 1).applyQuaternion(qB);    // wall's printed side
    const floorQ = this.q.copy(qA).multiply(RX_PI);

    // tabs stick out of the floor's front edge under their stop
    for (const tab of this.tabs) {
      if (!reducedMotion()) moving = tab.ext.step(dt) || moving; else tab.ext.snap(tab.ext.target);
      const e = tab.ext.value;
      tab.mesh.position.copy(a).multiplyScalar(E - 0.025 + e * 0.05).addScaledVector(X, tab.rig.slot.x).addScaledVector(up, 0.0015);
      tab.mesh.quaternion.copy(floorQ);
    }

    // dial and weather piece pinned on the wall
    const d = WALL.dial;
    this.dial.position.copy(b).multiplyScalar(d.y).addScaledVector(X, d.x).addScaledVector(front, 0.002);
    this.dial.quaternion.copy(qB).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (store.minutes / 1440) * Math.PI * 2));
    this.sky.position.copy(this.dial.position).addScaledVector(front, 0.004 + 0.01 * Math.sin(theta));
    this.sky.quaternion.copy(qB);

    // flap
    if (!reducedMotion()) moving = this.flapOpen.step(dt) || moving; else this.flapOpen.snap(this.flapOpen.target);
    const f = WALL.flap;
    this.flap.position.copy(b).multiplyScalar(f.y + f.h).addScaledVector(X, f.x).addScaledVector(front, 0.003);
    this.flap.quaternion.copy(qB).multiply(new THREE.Quaternion().setFromAxisAngle(X, -this.flapOpen.value * 2.5));

    // halo + hop on the active stop
    const act = this.activeRig();
    // a little hop when a stop becomes active: an impulse that lands back on the page
    if (act && act !== this.lastActive && theta > thetaMax * 0.9) { act.lift.target = 0; act.lift.velocity = 2.2; moving = true; }
    this.lastActive = act;
    this.halo.visible = !!act && theta > thetaMax * 0.9;
    if (this.pin) this.pin.visible = this.halo.visible;
    if (act && this.halo.visible) {
      const box = this.pin ? nameBoxes.get(this.day)?.[act.slot.index] : undefined;
      if (box) {
        if (this.haloFor !== act.slot.index) {
          const w = (box.x1 - box.x0) / K, h = (box.y1 - box.y0) / K, r = Math.min(0.014, h / 2);
          const sh = new THREE.Shape();
          sh.moveTo(-w / 2 + r, -h / 2); sh.lineTo(w / 2 - r, -h / 2); sh.absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0, false);
          sh.lineTo(w / 2, h / 2 - r); sh.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2, false);
          sh.lineTo(-w / 2 + r, h / 2); sh.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI, false);
          sh.lineTo(-w / 2, -h / 2 + r); sh.absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5, false);
          this.halo.geometry.dispose(); this.halo.geometry = new THREE.ShapeGeometry(sh, 6);
          this.haloFor = act.slot.index;
        }
        this.halo.position.copy(a).multiplyScalar((box.y0 + box.y1) / 2 / K).addScaledVector(X, (box.x0 + box.x1) / 2 / K - S / 2).addScaledVector(up, 0.0004);
      } else this.halo.position.copy(a).multiplyScalar(act.slot.d + 0.01).addScaledVector(X, act.slot.x).addScaledVector(up, 0.001);
      this.halo.quaternion.copy(floorQ);
      if (this.pin) {
        this.pin.position.copy(a).multiplyScalar(act.slot.d).addScaledVector(X, act.slot.x).addScaledVector(up, act.height + 0.022 + Math.max(0, act.lift.value) * 0.06);
        this.pin.quaternion.copy(qB);
      }
      if (store.nextStopId === act.stop.id && !store.manualTime && !reducedMotion() && this.pulseT < 4) {
        this.pulseT += dt;
        const s = 1 + 0.18 * Math.sin(this.pulseT * 5) * (1 - this.pulseT / 4);
        this.halo.scale.setScalar(s);
        moving = true;
      } else this.halo.scale.setScalar(1);
    }
    // time of day
    const tod = this.ctx.tod;
    if (tod && this.skyPanel && this.pathOverlay) {
      const s = tod.state;
      this.skyPanel.position.copy(front).multiplyScalar(0.0009);
      this.skyPanel.quaternion.copy(qB);
      applySky(this.skyPanel.material as THREE.ShaderMaterial, s);
      this.pathOverlay.position.copy(a).multiplyScalar(E / 2).addScaledVector(up, 0.0007);
      (this.pathOverlay.material as THREE.MeshBasicMaterial).color.setScalar(1 - 0.45 * s.night); // the printed map dims at night too
      this.pathOverlay.quaternion.copy(floorQ);
      this.popups.setTerrainColors([s.hills[0], s.hills[1], s.sea]);
      for (const w of this.windows) w.emissiveIntensity = s.night * 1.5;
      const fm = this.ctx.floorMat?.();
      if (fm) { fm.color.copy(s.groundNear).lerp(s.groundFar, 0.5); if (craft()) fm.color.lerp(CARD, 0.6); } // paper craft: a pale card, as in a model
    }
    return moving;
  }

  dispose() {
    this.unsub();
    this.popups.dispose();
    for (const t of this.textures) t.dispose();
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.geometry.userData.cached) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  }
}
