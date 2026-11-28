// Builds pop-up geometry from archetype data and poses it from the two page
// directions every frame. One StopRig per stop; each has its main model and,
// optionally, a plan-B model on the reverse that a pull-tab swaps in.
import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import type { Day, Stop, Theme } from '../types.ts';
import { archetype, type ColorSlot, type PanelDef } from './archetypes.ts';
import { drawPanel } from '../book/art.ts';
import { dayLayout, FOOT, type StopSlot } from '../book/layout.ts';
import { terrainPanels } from './terrain.ts';
import { canvasTexture, paperMaterial } from '../materials/paper.ts';
import { parallelPose, strutPose } from './fold.ts';
import { Spring, reducedMotion } from '../core/spring.ts';

const geoCache = new Map<string, THREE.ShapeGeometry>();

function silhouette(path: string, w: number, h: number): THREE.ShapeGeometry {
  const key = `${path}|${w}|${h}`;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const data = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${path}"/></svg>`);
  const shapes = data.paths.flatMap((p) => p.toShapes());
  const geo = new THREE.ShapeGeometry(shapes, 6);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    uv[i * 2] = x / 100;
    uv[i * 2 + 1] = 1 - y / 100;
    // path box (y down, base at 100) → panel space (x centred, y up from the base)
    pos.setXYZ(i, (x / 100 - 0.5) * w, (1 - y / 100) * h, 0);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  geoCache.set(key, geo);
  return geo;
}

const colorOf = (t: Theme, slot: ColorSlot) =>
  slot === 'accent' ? t.palette.accent : slot === 'paper' ? '#FBF9F3' : slot === 'ink' ? t.palette.ink : t.palette.secondary[slot];

interface PanelRig { def: PanelDef; mesh: THREE.Mesh; strut?: THREE.Mesh; d: number; x: number; s: number }

function buildPanels(panels: PanelDef[], slot: { x: number; d: number }, t: Theme, owner: THREE.Object3D, hit: object | null): PanelRig[] {
  return panels.map((p) => {
    // pop-ups exaggerate height: free-standing pieces are drawn 1.6× taller than their footprint
    const w = p.w * FOOT, h = p.h * FOOT * (p.w > 2 ? 1 : 1.6);
    const tex = canvasTexture(drawPanel(p.path, p.ink, colorOf(t, p.color), t, p.h / p.w, p.w > 2 ? 1024 : 256), 2);
    const mat = paperMaterial({ map: tex, grain: t.paper.grain, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(silhouette(p.path, w, h), mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (hit) mesh.userData.hit = hit;
    owner.add(mesh);
    const rig: PanelRig = { def: p, mesh, d: slot.d + (p.dz ?? 0) * 1.0, x: slot.x + (p.dx ?? 0) * FOOT, s: 0.004 };
    // The hidden strut that makes a free-standing parallel fold work lies flat on the page;
    // it is not drawn (see strutPose in fold.ts for its pose).
    return rig;
  });
}

export class StopRig {
  readonly group = new THREE.Group();
  readonly main: PanelRig[];
  readonly planB: PanelRig[];
  readonly slot: StopSlot;
  /** 0 = main model up, 1 = plan B swapped in. */
  readonly swap = new Spring(0, 11, 0.75);
  // lags the page angle: later stops follow a softer spring → stagger + ~8% overshoot
  private open: Spring;
  highlight = 0;

  readonly dayIndex: number;

  constructor(slot: StopSlot, t: Theme, dayIndex: number) {
    this.slot = slot;
    this.dayIndex = dayIndex;
    this.open = new Spring(0, Math.max(8, 17 - slot.index * 1.6), 0.62);
    const hit = { type: 'stop', stop: slot.stop, dayIndex, rig: this };
    this.main = buildPanels(archetype(slot.stop.archetype).panels, slot, t, this.group, hit);
    this.planB = slot.stop.planB ? buildPanels(archetype(slot.stop.planB.archetype).panels, slot, t, this.group, { ...hit, planB: true }) : [];
  }

  get stop(): Stop { return this.slot.stop; }

  private v = new THREE.Vector3(); private q = new THREE.Quaternion();
  private pivot = new THREE.Vector3();

  /** Pose from page directions. θ is the spread's opening angle; returns true while springs move. */
  pose(a: THREE.Vector3, b: THREE.Vector3, qA: THREE.Quaternion, qB: THREE.Quaternion, theta: number, thetaMax: number, dt: number): boolean {
    let moving = false;
    // the stop's own opening lags the page by `delay` seconds of spring time
    this.open.target = theta;
    if (reducedMotion() || dt === 0) this.open.snap(theta);
    else moving = this.open.step(dt) || moving;
    if (!reducedMotion()) moving = this.swap.step(dt) || moving;
    else this.swap.snap(this.swap.target);

    // effective B direction for this stop: page A rotated by the stop's lagging angle
    const th = THREE.MathUtils.clamp(this.open.value, 0, thetaMax * 1.08);
    const alphaA = Math.atan2(a.y, -a.z);
    const alphaB = alphaA - th;
    const bEff = this.v.set(0, Math.sin(alphaB), -Math.cos(alphaB)).clone();
    const qBEff = this.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), alphaB - Math.PI / 2).clone();

    // swap: rotate the whole model about its own vertical (bEff) by σ·π
    const sigma = this.swap.value;
    this.pivot.copy(a).multiplyScalar(this.slot.d).add(new THREE.Vector3(this.slot.x, 0, 0));
    const showMain = sigma < 0.5;

    const place = (rigs: PanelRig[], flip: boolean, visible: boolean) => {
      for (const r of rigs) {
        r.mesh.visible = visible;
        if (r.strut) r.strut.visible = visible;
        if (!visible) continue;
        if (r.def.hinge === 'layer') {
          // printed flat on page A, a hair above the paper
          r.mesh.position.copy(a).multiplyScalar(r.d).add(new THREE.Vector3(r.x, 0, 0)).addScaledVector(bEff, 0.0006);
          r.mesh.quaternion.copy(qA);
          continue;
        }
        parallelPose(a, qBEff, r.d, r.x, r.mesh.position, r.mesh.quaternion);
        if (r.strut) {
          strutPose(bEff, qA, r.s, r.x, r.strut.position, r.strut.quaternion);
          r.strut.scale.set(1, Math.max(1e-4, r.d), 1);
          r.strut.position.addScaledVector(bEff, -0.0004);
        }
        // swap rotation around the stop pivot
        const extra = flip ? Math.PI : 0;
        const rq = new THREE.Quaternion().setFromAxisAngle(bEff, sigma * Math.PI + extra);
        if (sigma !== 0 || flip) {
          for (const m of [r.mesh, r.strut]) {
            if (!m) continue;
            m.position.sub(this.pivot).applyQuaternion(rq).add(this.pivot);
            m.quaternion.premultiply(rq);
          }
        }
      }
    };
    place(this.main, false, showMain);
    place(this.planB, true, !showMain);
    void b; void qB;
    return moving;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.dispose();
      if (!(m.geometry instanceof THREE.ShapeGeometry)) m.geometry.dispose(); // shape geometries are cached
    });
    this.group.removeFromParent();
  }
}

export class DayPopups {
  readonly group = new THREE.Group();
  readonly rigs: StopRig[];
  private terrain: PanelRig[];
  constructor(day: Day, dayIndex: number, t: Theme) {
    this.rigs = dayLayout(day).map((slot) => new StopRig(slot, t, dayIndex));
    for (const r of this.rigs) this.group.add(r.group);
    this.terrain = terrainPanels(t).flatMap((p) => buildPanels([p], { x: 0, d: p.d }, t, this.group, null));
  }
  pose(a: THREE.Vector3, b: THREE.Vector3, qA: THREE.Quaternion, qB: THREE.Quaternion, theta: number, thetaMax: number, dt: number): boolean {
    let moving = false;
    for (const r of this.terrain) parallelPose(a, qB, r.d, r.x, r.mesh.position, r.mesh.quaternion);
    for (const r of this.rigs) moving = r.pose(a, b, qA, qB, theta, thetaMax, dt) || moving;
    return moving;
  }
  dispose() {
    this.rigs.forEach((r) => r.dispose());
    for (const r of this.terrain) { (r.mesh.material as THREE.MeshStandardMaterial).map?.dispose(); (r.mesh.material as THREE.Material).dispose(); }
    this.group.removeFromParent();
  }
}
