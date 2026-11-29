// Builds pop-up geometry from archetype data and poses it from the two page
// directions every frame. One StopRig per stop; each has its main model and,
// optionally, a plan-B model on the reverse that a pull-tab swaps in.
import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Day, Stop, Theme } from '../types.ts';
import { archetypePanels, type ColorSlot, type PanelDef } from './archetypes.ts';
import { drawPanel } from '../book/art.ts';
import { craft, dayLayout, FOOT, mapPages, type StopSlot } from '../book/layout.ts';
import { dayProps, PROP_PANELS } from '../book/props.ts';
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
  geo.userData.cached = true;
  geoCache.set(key, geo);
  return geo;
}

interface Volume { body: THREE.BufferGeometry; windows: THREE.BufferGeometry | null; lines: THREE.BufferGeometry | null; frames: THREE.BufferGeometry | null; roofs: THREE.BufferGeometry | null }
const volCache = new Map<string, Volume>();

/** Path box (y down, base at 100) → panel space: x centred, y up from the base, z backwards. */
function toPanelSpace(geo: THREE.BufferGeometry, w: number, h: number, zScale: number) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    // flipping y and z together keeps the winding (and so the outward normals) intact
    pos.setXYZ(i, (pos.getX(i) / 100 - 0.5) * w, (1 - pos.getY(i) / 100) * h, -pos.getZ(i) * zScale);
  }
  geo.deleteAttribute('normal');
  const flat = geo.index ? geo.toNonIndexed() : geo;
  flat.computeVertexNormals();
  return flat;
}

/** Diorama volume: the silhouette extruded with a soft bevel, plus cut windows as closed ink shapes. */
function volume(path: string, ink: string | undefined, w: number, h: number, depth: number, box = false): Volume {
  const bev = craft() ? 0.22 : 0.8; // paper craft: crisp folded edges instead of a soft toy bevel
  const key = `${path}|${ink}|${w}|${h}|${depth}|${bev}|${box}`;
  const hit = volCache.get(key);
  if (hit) return hit;
  const loader = new SVGLoader();
  const shapes = loader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${path}"/></svg>`).paths.flatMap((p) => p.toShapes());
  const D = 10; // extrude depth in path units, rescaled to `depth` world units
  const body = toPanelSpace(new THREE.ExtrudeGeometry(shapes, { depth: D, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: craft() ? 1 : 2, curveSegments: 8 }), w, h, depth / D);
  let windows: THREE.BufferGeometry | null = null;
  if (ink) {
    const closed = loader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${ink}"/></svg>`).paths
      .flatMap((p) => { p.subPaths = p.subPaths.filter((sp) => sp.autoClose); return p.toShapes(); });
    if (closed.length) {
      windows = toPanelSpace(new THREE.ExtrudeGeometry(closed, { depth: 1, bevelEnabled: false, curveSegments: 4 }), w, h, 0.001);
      windows.translate(0, 0, (craft() ? bev * (depth / D) : 0.0021) + 0.0008); // sit proud of the bevelled front face
    }
  }
  // paper craft: the open ink strokes (cornices, columns, roof lines) become thin strips glued on the face
  let lines: THREE.BufferGeometry | null = null;
  if (ink && craft()) {
    const style = SVGLoader.getStrokeStyle(1.7, '#000', 'round', 'round', 4);
    const strokes = loader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${ink}"/></svg>`).paths
      .flatMap((p) => p.subPaths.filter((sp) => !sp.autoClose).map((sp) => SVGLoader.pointsToStroke(sp.getPoints(), style)))
      .filter((x): x is THREE.BufferGeometry => !!x && !!x.attributes.position && x.attributes.position.count > 0);
    if (strokes.length) {
      const merged = mergeGeometries(strokes.map((x) => { x.deleteAttribute('uv'); x.deleteAttribute('normal'); return x; }));
      if (merged) { lines = toPanelSpace(merged, w, h, 0); lines.translate(0, 0, bev * (depth / D) + 0.0006); lines.userData.cached = true; }
    }
  }
  // paper craft boxes (a building's body): pale frames behind the windows, the faces that look up split off as
  // the roof's own group, and a roof card laid over every top edge with a small overhang
  let frames: THREE.BufferGeometry | null = null, roofs: THREE.BufferGeometry | null = null;
  if (box) {
    if (ink) {
      const fr = loader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${ink}"/></svg>`).paths
        .flatMap((p) => { p.subPaths = p.subPaths.filter((sp) => sp.autoClose); return p.toShapes(); })
        .map((sh) => {
          const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false, curveSegments: 4 }); g.computeBoundingBox();
          const b = g.boundingBox!, cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, m = 1.5;
          return g.translate(-cx, -cy, 0).scale(1 + (2 * m) / Math.max(1, b.max.x - b.min.x), 1 + (2 * m) / Math.max(1, b.max.y - b.min.y), 1).translate(cx, cy, 0);
        });
      if (fr.length) { frames = toPanelSpace(mergeGeometries(fr)!, w, h, 0.001); frames.translate(0, 0, bev * (depth / D) + 0.0002); frames.userData.cached = true; }
    }
    // regroup: 0 faces, 1 walls, 2 roof (side faces whose normal points up)
    const pos = body.attributes.position as THREE.BufferAttribute, nor = body.attributes.normal as THREE.BufferAttribute, uvA = body.attributes.uv as THREE.BufferAttribute;
    const buckets: number[][] = [[], [], []];
    for (const gr of body.groups) for (let i = gr.start; i < gr.start + gr.count; i += 3) buckets[gr.materialIndex === 0 ? 0 : nor.getY(i) > 0.3 ? 2 : 1].push(i);
    const order = buckets.flat(), P = new Float32Array(order.length * 9), N = new Float32Array(order.length * 9), U = new Float32Array(order.length * 6);
    order.forEach((i, k) => { for (let j = 0; j < 3; j++) {
      P.set([pos.getX(i + j), pos.getY(i + j), pos.getZ(i + j)], k * 9 + j * 3); N.set([nor.getX(i + j), nor.getY(i + j), nor.getZ(i + j)], k * 9 + j * 3); U.set([uvA.getX(i + j), uvA.getY(i + j)], k * 6 + j * 2);
    } });
    body.setAttribute('position', new THREE.BufferAttribute(P, 3)); body.setAttribute('normal', new THREE.BufferAttribute(N, 3)); body.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    body.clearGroups(); let at = 0; buckets.forEach((b, m) => { body.addGroup(at, b.length * 3, m); at += b.length * 3; });
    // roof cards
    const slabs: THREE.BufferGeometry[] = [], o = 0.0075, th = 0.0035;
    for (const sh of shapes) {
      const pts = sh.getPoints(8).map((p) => new THREE.Vector2((p.x / 100 - 0.5) * w, (1 - p.y / 100) * h));
      let area = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p.x * q.y - q.x * p.y; });
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length], e = q.clone().sub(p), len = e.length();
        if (len < Math.max(0.012, w * 0.12)) return;
        const n = new THREE.Vector2(e.y, -e.x).multiplyScalar((area > 0 ? 1 : -1) / len);
        if (n.y < 0.35) return;
        const g = new THREE.BoxGeometry(len + 2 * o, th, depth + 2 * o);
        g.rotateZ(Math.atan2(e.y, e.x)); g.translate((p.x + q.x) / 2 + n.x * th * 0.45, (p.y + q.y) / 2 + n.y * th * 0.45, -depth / 2);
        slabs.push(g);
      });
    }
    if (slabs.length) { roofs = mergeGeometries(slabs)!; roofs.userData.cached = true; }
  }
  body.userData.cached = true;
  if (windows) windows.userData.cached = true;
  const v = { body, windows, lines, frames, roofs };
  volCache.set(key, v);
  return v;
}

const WHITE = new THREE.Color('#FFFFFF');
const shade = (hex: string, toward: string, k: number) => new THREE.Color(hex).lerp(new THREE.Color(toward), k);

const colorOf = (t: Theme, slot: ColorSlot) =>
  slot === 'accent' ? t.palette.accent : slot === 'paper' ? (t.look ? '#FFFFFF' : '#FBF9F3') : slot === 'ink' ? t.palette.ink : t.palette.secondary[slot];

interface PanelRig { def: PanelDef; mesh: THREE.Mesh; strut?: THREE.Mesh; d: number; x: number; s: number }

function buildPanels(panels: PanelDef[], slot: { x: number; d: number; scale?: number }, t: Theme, owner: THREE.Object3D, hit: object | null): PanelRig[] {
  const k = slot.scale ?? 1;
  return panels.map((p) => {
    // pop-ups exaggerate height: free-standing pieces are drawn 1.6× taller than their footprint
    const w = p.w * FOOT * k, h = p.h * FOOT * k * (p.w > 2 ? 1 : t.look ? 2.0 : 1.6);
    let mesh: THREE.Mesh;
    if (t.look) {
      const terrain = p.w > 2;
      const base = p.hex ?? colorOf(t, p.color);
      const box = craft() && !terrain && !!p.deep;
      const v = volume(p.path, terrain ? undefined : p.ink, w, h, terrain ? 0.006 : box ? p.deep! * FOOT * k : craft() ? 0.008 : FOOT * 0.13, box);
      // paper craft: coloured card with a pale core showing on every cut edge (extrude groups: 0 faces, 1 sides);
      // a box is the same card all round, its upward faces in the roof's colour
      const roof = p.roof ?? shade(base, t.palette.shadow, 0.16);
      mesh = new THREE.Mesh(v.body, !craft() ? new THREE.MeshStandardMaterial({ color: base, roughness: 0.82, metalness: 0 })
        : terrain ? [paperMaterial({ color: base, grain: 1.6 }), paperMaterial({ color: shade(base, '#FFFFFF', 0.5), grain: 1.2 })]
        : box ? [paperMaterial({ color: base, grain: 1.8 }), paperMaterial({ color: base, grain: 1.8 }), paperMaterial({ color: roof, grain: 1.8 })]
        : [paperMaterial({ color: base, grain: 1.8 }), paperMaterial({ color: shade(base, '#FFFFFF', 0.72), grain: 1.2 })]);
      if (v.frames) mesh.add(new THREE.Mesh(v.frames, paperMaterial({ color: shade(base, '#FFFFFF', 0.8), grain: 1.2 })));
      if (v.roofs) { const r = new THREE.Mesh(v.roofs, paperMaterial({ color: roof, grain: 1.8 })); r.castShadow = true; r.receiveShadow = true; mesh.add(r); }
      if (v.lines) mesh.add(new THREE.Mesh(v.lines, new THREE.MeshStandardMaterial({ color: shade(base, t.palette.shadow, 0.3), roughness: 0.95, side: THREE.DoubleSide })));
      if (v.windows) {
        const winMat = new THREE.MeshStandardMaterial({ color: shade(base, t.palette.shadow, craft() ? 0.5 : 0.28), roughness: 0.9, emissive: '#FFD27A', emissiveIntensity: 0 });
        winMat.name = 'window'; // lit at night by the time of day
        const win = new THREE.Mesh(v.windows, winMat);
        mesh.add(win);
      }
    } else {
      const tex = canvasTexture(drawPanel(p.path, p.ink, colorOf(t, p.color), t, p.h / p.w, p.w > 2 ? 1024 : 256), 2);
      const mat = paperMaterial({ map: tex, grain: t.paper.grain, side: THREE.DoubleSide });
      mesh = new THREE.Mesh(silhouette(p.path, w, h), mat);
    }
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (hit) mesh.userData.hit = hit;
    owner.add(mesh);
    const rig: PanelRig = { def: p, mesh, d: slot.d + (p.dz ?? 0) * k, x: slot.x + (p.dx ?? 0) * FOOT * k, s: 0.004 };
    // The hidden strut that makes a free-standing parallel fold work lies flat on the page;
    // it is not drawn (see strutPose in fold.ts for its pose).
    return rig;
  });
}

/** An invisible card behind the largest piece, so taps through gaps (arches, colonnades) still pick the stop. */
function hitProxy(panels: PanelRig[]) {
  if (!panels.length) return;
  const big = panels.reduce((a, b) => (b.def.w * b.def.h > a.def.w * a.def.h ? b : a));
  const g = big.mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const box = g.boundingBox!, size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  if (!size.x || !size.y) return;
  const geo = new THREE.PlaneGeometry(size.x, size.y);
  geo.translate(c.x, c.y, c.z); // mid-depth: hidden inside the volume, reachable through its gaps
  const proxy = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  proxy.userData.hit = big.mesh.userData.hit;
  big.mesh.add(proxy);
}

/** Paper craft boxes are flat while the page is nearly shut and reach their depth as it opens. */
const boxDepth = (theta: number) => Math.max(0.05, THREE.MathUtils.smoothstep(theta, 0.25, 1.3));

export class StopRig {
  readonly group = new THREE.Group();
  readonly main: PanelRig[];
  readonly planB: PanelRig[];
  readonly slot: StopSlot;
  /** 0 = main model up, 1 = plan B swapped in. */
  readonly swap = new Spring(0, 11, 0.75);
  // lags the page angle: later stops follow a softer spring → stagger + ~8% overshoot
  private open: Spring;
  /** 0..1 selection hop: the chosen model lifts a little off the page and settles. */
  readonly lift = new Spring(0, 15, 0.5);

  readonly dayIndex: number;
  private readonly solid: boolean; // diorama volumes (depth + bevel) vs flat paper cut-outs

  constructor(slot: StopSlot, t: Theme, dayIndex: number, variant = 0) {
    this.slot = slot;
    this.solid = !!t.look;
    this.dayIndex = dayIndex;
    this.open = new Spring(0, Math.max(8, 17 - slot.index * 1.6), 0.62);
    const hit = { type: 'stop', stop: slot.stop, dayIndex, rig: this };
    this.main = buildPanels(archetypePanels(slot.stop.archetype, variant), slot, t, this.group, hit);
    this.planB = slot.stop.planB ? buildPanels(archetypePanels(slot.stop.planB.archetype), slot, t, this.group, { ...hit, planB: true }) : [];
    hitProxy(this.main); hitProxy(this.planB);
  }

  get stop(): Stop { return this.slot.stop; }
  /** Height of the model now standing (its plan B when swapped in), in world units. */
  get height(): number {
    let h = 0;
    for (const r of this.swap.target > 0.5 && this.planB.length ? this.planB : this.main) {
      if (r.def.hinge === 'layer') continue;
      const g = r.mesh.geometry; if (!g.boundingBox) g.computeBoundingBox();
      h = Math.max(h, g.boundingBox!.max.y);
    }
    return h;
  }

  private v = new THREE.Vector3(); private q = new THREE.Quaternion();
  private pivot = new THREE.Vector3(); private nA = new THREE.Vector3();

  /** Pose from page directions. θ is the spread's opening angle; returns true while springs move. */
  pose(a: THREE.Vector3, b: THREE.Vector3, qA: THREE.Quaternion, qB: THREE.Quaternion, theta: number, thetaMax: number, dt: number): boolean {
    let moving = false;
    // the stop's own opening lags the page by `delay` seconds of spring time
    const closing = theta < this.open.target; // the page angle went down since the last pose
    this.open.target = theta;
    if (reducedMotion() || dt === 0) this.open.snap(theta);
    else moving = this.open.step(dt) || moving;
    // While the page closes it folds down onto the model: lagging there would make the model cut
    // through the turning leaf, so it is never more open than its page. (Opening keeps the lag and
    // the overshoot: `closing` looks at the page, not at the spring.)
    if (closing && this.open.value > theta) this.open.snap(theta);
    if (!reducedMotion()) { moving = this.swap.step(dt) || moving; moving = this.lift.step(dt) || moving; }
    else { this.swap.snap(this.swap.target); this.lift.snap(0); }

    // effective B direction for this stop: page A rotated by the stop's lagging angle
    const th = THREE.MathUtils.clamp(this.open.value, 0, thetaMax * 1.08);
    // a volume lying almost flat on its page would poke its bevel and windows through the leaf:
    // like a real folded pop-up, it only shows once it has lifted a little
    this.group.visible = !this.solid || th > 0.16;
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
        if (r.def.deep && craft()) r.mesh.scale.z = boxDepth(th); // a box unfolds to its depth as the page opens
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
    // selection hop: lift every standing panel along its own vertical
    const hop = Math.max(0, this.lift.value) * 0.06; // ~9 mm peak, never sinks into the page
    if (Math.abs(hop) > 1e-5) for (const r of [...this.main, ...this.planB]) if (r.def.hinge !== 'layer') r.mesh.position.addScaledVector(bEff, hop);
    // A volume's bevel and windows reach a few mm past its base. Standing, that disappears into the
    // floor; lying almost flat on a turning leaf it would show through the leaf as thin lines. So the
    // model leaves its page by up to 4 mm as it folds flat (0 when fully open: no floating).
    if (this.solid) {
      const off = 0.004 * (1 - Math.sin(Math.min(th, Math.PI / 2)));
      if (off > 1e-5) {
        this.nA.set(0, 0, -1).applyQuaternion(qA); // page A's inner face points into the spread
        for (const r of [...this.main, ...this.planB]) if (r.def.hinge !== 'layer') r.mesh.position.addScaledVector(this.nA, off);
      }
    }
    void b; void qB;
    return moving;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mat of ([] as THREE.Material[]).concat(m.material)) { (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose(); }
      if (!m.geometry.userData.cached) m.geometry.dispose(); // silhouettes and volumes are cached
    });
    this.group.removeFromParent();
  }
}

export class DayPopups {
  readonly group = new THREE.Group();
  readonly rigs: StopRig[];
  private terrain: PanelRig[];
  private props: PanelRig[] = [];
  constructor(day: Day, dayIndex: number, t: Theme) {
    // generic food stops: the day index plus how many came before on the same page picks the facade
    this.rigs = dayLayout(day).map((slot, i) => new StopRig(slot, t, dayIndex,
      dayIndex + day.stops.slice(0, i).filter((s) => s.archetype === slot.stop.archetype).length));
    for (const r of this.rigs) this.group.add(r.group);
    const terrain = mapPages() ? 'hills' : day.terrain ?? t.terrain; // map pages draw the sea on the floor
    this.terrain = terrainPanels({ ...t, terrain }).flatMap((p) => buildPanels([p], { x: 0, d: p.d }, t, this.group, null));
    // paper craft: cut-out trees on the land and boats on the sea, standing like the backdrop layers
    const trip = mapPages();
    if (craft() && trip) for (const pr of dayProps(day, trip).props) this.props.push(...buildPanels(PROP_PANELS[pr.kind](pr.v), { x: pr.x, d: pr.d, scale: pr.s }, t, this.group, null));
  }
  /** Diorama: recolour the backdrop layers (back ridge, front ridge, sea). */
  setTerrainColors(colors: THREE.Color[]) {
    this.terrain.forEach((r, i) => {
      if (!colors[i]) return;
      const m = ([] as THREE.Material[]).concat(r.mesh.material) as THREE.MeshStandardMaterial[];
      m[0].color.copy(colors[i]);
      if (m[1]) m[1].color.copy(colors[i]).lerp(WHITE, 0.45); // paper craft: the ridge's cut edge
    });
  }

  pose(a: THREE.Vector3, b: THREE.Vector3, qA: THREE.Quaternion, qB: THREE.Quaternion, theta: number, thetaMax: number, dt: number): boolean {
    let moving = false;
    for (const r of [...this.terrain, ...this.props]) { parallelPose(a, qB, r.d, r.x, r.mesh.position, r.mesh.quaternion); if (r.def.deep) r.mesh.scale.z = boxDepth(theta); }
    for (const r of this.rigs) moving = r.pose(a, b, qA, qB, theta, thetaMax, dt) || moving;
    return moving;
  }
  dispose() {
    this.rigs.forEach((r) => r.dispose());
    for (const r of [...this.terrain, ...this.props]) r.mesh.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) for (const mat of ([] as THREE.Material[]).concat(m.material)) mat.dispose(); });
    this.group.removeFromParent();
  }
}
