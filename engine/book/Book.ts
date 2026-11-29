// The book rig: leaves hinged on the spine, a single progress value p that
// drives every leaf angle, page-turn gestures, fast flips and the camera.
//
//   p = 0            closed on the desk
//   p ∈ (0,1)        cover opening (the page stack rises with it on a 90° book)
//   p = s + 1        spread s fully open (s = 0 endpaper, 1..D days, D+1 pocket)
//
// Leaf i angle α_i (see popups/fold.ts for the convention): flipped leaves lie at π
// (the floor), unflipped ones stand at αU (π/2 on the 90° book).
import * as THREE from 'three';
import type { Theme, Trip } from '../types.ts';
import { craft, E, S, leafCount, spreadKind, spreadCount, type SpreadKind } from './layout.ts';
import { canvasTexture, paperMaterial } from '../materials/paper.ts';
import { dir, leafQuat } from '../popups/fold.ts';
import { Spring, easeInOutCubic, easeOutCubic, reducedMotion } from '../core/spring.ts';
import type { Stage } from '../core/stage.ts';


const PI = Math.PI;
const THICK = 0.0008; // per-leaf stack offset
const COVER_OUT = 0.003 - 0.0003; // cover half-thickness minus page half-thickness

export interface FaceArt { canvas: HTMLCanvasElement; onDraw?: (tex: THREE.CanvasTexture) => void }
export interface ArtProvider {
  cover(): HTMLCanvasElement;
  cloth(): HTMLCanvasElement;
  floor(s: number, kind: SpreadKind): HTMLCanvasElement;
  wall(s: number, kind: SpreadKind): HTMLCanvasElement;
}

export interface Hit { type: string; [k: string]: unknown }

/** Everything that lives on a spread besides its printed faces (pop-ups, mechanics). */
export interface SpreadRig {
  group: THREE.Object3D;
  /** a, b: page directions; qA, qB: page rotations; θ = opening angle. Returns true while animating. */
  pose(a: THREE.Vector3, b: THREE.Vector3, qA: THREE.Quaternion, qB: THREE.Quaternion, theta: number, thetaMax: number, dt: number): boolean;
  dispose(): void;
}
export type SpreadFactory = (s: number, kind: SpreadKind) => SpreadRig | null;
export interface DragHandler { move(dx: number, dy: number, x: number, y: number): void; end(vx: number, vy: number): void }

class Leaf {
  readonly group = new THREE.Group();
  readonly front: THREE.Mesh;
  readonly back: THREE.Mesh;
  readonly frontMat: ReturnType<typeof paperMaterial>;
  readonly backMat: ReturnType<typeof paperMaterial>;
  alpha = 0;
  readonly index: number;

  constructor(index: number, isCover: boolean, theme: Theme, blank: THREE.Texture) {
    this.index = index;
    const w = isCover ? S + 0.024 : S, h = isCover ? E + 0.016 : E;
    const geo = new THREE.PlaneGeometry(w, h, 1, 24).translate(0, h / 2, 0);
    const backGeo = geo.clone();
    const uv = backGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), 1 - uv.getY(i));
    // diorama: a small self-lift keeps a turning page from going dark grey when it grazes the light
    const mk = () => paperMaterial({ map: blank, grain: theme.paper.grain, bend: true, extent: h, lift: theme.look ? 0.12 : 0 });
    this.frontMat = mk();
    this.backMat = mk();
    this.front = new THREE.Mesh(geo, this.frontMat);
    this.back = new THREE.Mesh(backGeo, this.backMat);
    const half = isCover ? 0.003 : 0.0003;
    this.front.position.z = half;
    this.back.position.z = -half;
    this.back.rotation.y = PI;
    for (const m of [this.front, this.back]) { m.castShadow = true; m.receiveShadow = true; m.userData.leaf = this; }
    this.group.add(this.front, this.back);
    if (isCover) { // board edge
      const edge = new THREE.Mesh(new THREE.BoxGeometry(w - 0.001, h - 0.001, half * 2 - 0.0008).translate(0, h / 2, 0),
        new THREE.MeshStandardMaterial({ color: theme.look ? new THREE.Color(theme.palette.paper) : new THREE.Color(theme.palette.accent).multiplyScalar(0.7), roughness: 0.9 }));
      edge.castShadow = true;
      this.group.add(edge);
    }
  }

  setBend(b: number) { this.frontMat.userData.paper.uBend.value = b; this.backMat.userData.paper.uBend.value = -b; }
}

export class Book {
  readonly root = new THREE.Group();
  readonly leaves: Leaf[] = [];
  readonly spreads: number;
  readonly thetaMax = PI / 2;   // 90° vertical pop-up (mobile layout)
  readonly alphaU = PI / 2;
  readonly p = new Spring(0, 9, 0.85);
  private tween: { from: number; to: number; t: number; dur: number; ease: (t: number) => number } | null = null;
  private dragging = false;
  private mounted = new Map<number, { rig?: SpreadRig | null; tex: THREE.Texture[] }>();
  factory: SpreadFactory | null = null;
  /** Screen pixels covered by UI at the top and bottom; the camera frames the book between them. */
  insets = { top: 0, bottom: 0, right: 0 };
  /** UI insets while the book is closed; the framing blends to \insets\ as the cover opens (no lurch). */
  insetsClosed: { top: number; bottom: number; right: number } | null = null;
  /** −1..1 camera drift from pointer or device tilt (0 = centred). */
  readonly parallax = new THREE.Vector2();
  private blank: THREE.Texture;
  private lastBendVel = 0;
  readonly hitTargets: THREE.Object3D[] = [];
  onSpreadChange: ((s: number) => void) | null = null;
  onTap: ((hit: Hit | null, point: THREE.Intersection | null) => void) | null = null;
  onDragStart: ((hit: Hit, i: THREE.Intersection) => DragHandler | null) | null = null;
  private currentSpread = -1;

  readonly stage: Stage; readonly trip: Trip; readonly theme: Theme; readonly art: ArtProvider;

  constructor(stage: Stage, trip: Trip, theme: Theme, art: ArtProvider, factory: SpreadFactory | null = null) {
    this.stage = stage; this.trip = trip; this.theme = theme; this.art = art; this.factory = factory;
    this.spreads = spreadCount(trip);
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const g = c.getContext('2d')!; g.fillStyle = theme.palette.paper; g.fillRect(0, 0, 4, 4);
    this.blank = canvasTexture(c);
    const n = leafCount(trip);
    for (let i = 0; i < n; i++) {
      const leaf = new Leaf(i, i === 0 || i === n - 1, theme, this.blank);
      this.leaves.push(leaf);
      this.root.add(leaf.group);
      this.hitTargets.push(leaf.front, leaf.back);
    }
    this.setTex(this.leaves[0].frontMat, canvasTexture(art.cover()));
    this.setTex(this.leaves[n - 1].backMat, canvasTexture(art.cloth()));
    stage.scene.add(this.root);
    stage.lamp.target.position.set(0, 0, 0.1);
    this.layout(0);
    this.bindInput();
  }

  // ── angles ────────────────────────────────────────────────────────
  get maxP() { return this.leaves.length - 1; }

  alphaOf(i: number, p: number): number {
    const k = Math.min(Math.floor(p), this.leaves.length - 1), f = p - k;
    if (k === 0) return i === 0 ? PI * f : this.alphaU * f;
    if (i < k) return PI;
    if (i === k) return this.alphaU + (PI - this.alphaU) * f;
    return this.alphaU;
  }

  /** Spread currently "in front": the one most open. */
  get spread(): number { return Math.max(-1, Math.round(this.p.value) - 1); }
  /** Spread the book is turning to (equals `spread` at rest): repeated taps and keys count from here, so none is lost mid-turn. */
  get heading(): number { return Math.round(this.tween ? this.tween.to : this.p.target) - 1; }

  // ── layout every frame ─────────────────────────────────────────────
  private q = new THREE.Quaternion(); private qa = new THREE.Quaternion(); private qb = new THREE.Quaternion();
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private nrm = new THREE.Vector3();

  private layout(dt: number): boolean {
    const p = this.p.value;
    let moving = false;
    const k = Math.floor(p);
    this.leaves.forEach((leaf, i) => {
      const al = this.alphaOf(i, p);
      leaf.alpha = al;
      leaf.group.quaternion.copy(leafQuat(al, this.q));
      // stack offset along the leaf's back normal keeps leaves from z-fighting
      this.nrm.set(0, 0, -1).applyQuaternion(leaf.group.quaternion);
      // relative to the turning leaf, so the visible floor and wall sit near 0
      const order = i - k;
      leaf.group.position.copy(this.nrm).multiplyScalar(order * THICK);
      // covers are thicker boards: push them outward so their inside face sits where a page would
      if (i === 0) leaf.group.position.addScaledVector(this.nrm, -COVER_OUT);
      if (i === this.leaves.length - 1) leaf.group.position.addScaledVector(this.nrm, COVER_OUT);
      // The curl only suits printed pages: in the diorama the sky panel and the pop-ups ride
      // rigidly on the leaf, and a curled leaf would let them poke through it.
      leaf.setBend(i === k && !reducedMotion() && !this.theme.look ? THREE.MathUtils.clamp(-this.lastBendVel * 0.05, -0.12, 0.12) : 0);
    });
    // mount spreads near the current one, pose their pop-ups
    const s0 = Math.max(0, k - 2), s1 = Math.min(this.spreads - 1, k + 1);
    // A button flip only mounts around its destination: building the spreads it flies past
    // (canvases, pop-up meshes) is what made long jumps stutter. Those pages flash by blank.
    const tw = this.tween;
    const d0 = tw ? Math.max(0, Math.round(tw.to) - 2) : s0, d1 = tw ? Math.min(this.spreads - 1, Math.round(tw.to)) : s1;
    for (const s of [...this.mounted.keys()]) if ((s < s0 || s > s1) && (s < d0 || s > d1)) this.unmount(s);
    for (let s = d0; s <= d1; s++) if (!this.mounted.has(s)) this.mount(s);
    for (const [s, m] of this.mounted) {
      if (!m.rig) continue;
      const aA = this.leaves[s].alpha, aB = this.leaves[s + 1].alpha;
      const theta = aA - aB;
      // Diorama volumes have depth and bevels: in a nearly closed spread they would poke through
      // the page, so they appear only once it is open a few degrees (they are flat before that).
      m.rig.group.visible = theta > (this.theme.look ? 0.14 : 0.002);
      if (!m.rig.group.visible) continue;
      dir(aA, this.a); dir(aB, this.b);
      leafQuat(aA, this.qa); leafQuat(aB, this.qb);
      moving = m.rig.pose(this.a, this.b, this.qa, this.qb, theta, this.thetaMax, dt) || moving;
    }
    this.frame();
    const sp = this.spread;
    if (sp !== this.currentSpread) { this.currentSpread = sp; this.onSpreadChange?.(sp); }
    return moving;
  }

  // ── camera ─────────────────────────────────────────────────────────
  private camPos = new THREE.Vector3(); private camTarget = new THREE.Vector3();
  private frame() {
    const cam = this.stage.camera;
    const open = THREE.MathUtils.smoothstep(this.p.value, 0, 1);
    const target = this.camTarget.set(0, 0.24 * open, -E * 0.5 * (1 - open) + E * 0.28 * open);
    const diorama = !!this.theme.look;
    const elev = THREE.MathUtils.lerp(1.15, craft() ? 0.74 : diorama ? 0.58 : 0.62, open); // radians above the desk (diorama: high enough to read the floor)
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect);
    const vHalf = THREE.MathUtils.degToRad(cam.fov / 2);
    // Keep the book in the free area left by the UI (header, bottom panel, right column on desktop).
    const h = this.stage.canvas.clientHeight || 1, w = this.stage.canvas.clientWidth || 1;
    // while the cover opens, ease from the closed-book framing to the open one (the UI switches at p = 0.5)
    const ins = this.insets, ic = this.insetsClosed;
    const kOpen = ic ? THREE.MathUtils.smoothstep(this.p.value, 0.5, 1) : 1;
    const lerpI = (a: number, b: number) => a + (b - a) * kOpen;
    const it = ic ? { top: lerpI(ic.top, ins.top), bottom: lerpI(ic.bottom, ins.bottom), right: lerpI(ic.right, ins.right) } : ins;
    const band = Math.max(120, h - it.top - it.bottom);
    const free = Math.max(200, w - it.right);
    const shiftY = h / 2 - (it.top + band / 2);
    const shiftX = w / 2 - free / 2;
    if (it.top || it.bottom || it.right) cam.setViewOffset(w, h, shiftX, shiftY, w, h); else cam.clearViewOffset();
    // on wide free areas the book does not need to fill the width: keep a margin around it;
    // on phones the closed cover gets a little more air than the open book
    const widthFill = diorama ? (free / band > 1.2 ? 1.25 : THREE.MathUtils.lerp(1.18, 1.08, open)) : 1.03;
    const needW = ((S * widthFill) / 2) * (w / free), needH = (open ? E * (diorama ? 0.78 : 1.0) : E * 0.62) * (h / band);
    let dist = Math.max(needW / Math.tan(hHalf), needH / Math.tan(vHalf)) + (diorama ? 0.05 : 0.15);
    if (diorama) {
      // widthFill is measured on the target plane, but the corner nearest the camera projects wider:
      // the front cover board's corner (at the spine when closed, under the floor's front edge when
      // open). Back off until it clears a 12 px margin.
      // Screen x of a point = free/2 + x / (depth · tan hHalf) · w/2, with depth = dist − (P − target)·u.
      const cx = S / 2 + 0.012, cz = THREE.MathUtils.lerp(0, E + 0.016, open);
      const along = -target.y * Math.sin(elev) + (cz - target.z) * Math.cos(elev); // (P − target)·u, P = (cx, 0, cz)
      const room = Math.max(1, free / 2 - 12) / (w / 2);
      dist = Math.max(dist, along + cx / (room * Math.tan(hHalf)));
    }
    this.camPos.set(0, Math.sin(elev) * dist, Math.cos(elev) * dist).add(target);
    // gentle parallax (pointer or device tilt): the camera drifts, the book stays put
    this.camPos.x += this.parallax.x * 0.06 * open;
    this.camPos.y += this.parallax.y * 0.035 * open;
    cam.position.copy(this.camPos);
    cam.lookAt(target);
  }

  // ── textures ───────────────────────────────────────────────────────
  private setTex(mat: THREE.MeshStandardMaterial, tex: THREE.Texture) {
    if (mat.map && mat.map !== this.blank) mat.map.dispose();
    mat.map = tex;
    mat.needsUpdate = true;
  }

  private mount(s: number) {
    const kind = spreadKind(this.trip, s);
    const floor = canvasTexture(this.art.floor(s, kind), 8);
    const wall = canvasTexture(this.art.wall(s, kind), 8);
    this.setTex(this.leaves[s].backMat, floor);
    this.setTex(this.leaves[s + 1].frontMat, wall);
    const entry: { rig?: SpreadRig | null; tex: THREE.Texture[] } = { tex: [floor, wall] };
    entry.rig = this.factory?.(s, kind) ?? null;
    if (entry.rig) {
      this.root.add(entry.rig.group);
      entry.rig.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.hit) this.hitTargets.push(o); });
    }
    this.mounted.set(s, entry);
  }

  private unmount(s: number) {
    const m = this.mounted.get(s);
    if (!m) return;
    this.setTex(this.leaves[s].backMat, this.blank);
    this.setTex(this.leaves[s + 1].frontMat, this.blank);
    if (m.rig) {
      const gone = new Set<THREE.Object3D>();
      m.rig.group.traverse((o) => gone.add(o));
      for (let i = this.hitTargets.length - 1; i >= 0; i--) if (gone.has(this.hitTargets[i])) this.hitTargets.splice(i, 1);
      m.rig.group.removeFromParent();
      m.rig.dispose();
    }
    this.mounted.delete(s);
  }

  /** Redraw one face (e.g. when the weather arrives). */
  redraw(s: number) {
    if (!this.mounted.has(s)) return;
    const kind = spreadKind(this.trip, s);
    const wall = canvasTexture(this.art.wall(s, kind), 8);
    this.setTex(this.leaves[s + 1].frontMat, wall);
    this.stage.invalidate();
  }

  /** Redraw the cover (e.g. once late web fonts have arrived). */
  redrawCover() { this.setTex(this.leaves[0].frontMat, canvasTexture(this.art.cover())); this.stage.invalidate(); }

  /** Rebuild every mounted spread (e.g. when the weather arrives). */
  refreshAll() { for (const s of [...this.mounted.keys()]) this.unmount(s); this.layout(0); this.stage.invalidate(); }

  rigOf(s: number) { return this.mounted.get(s)?.rig ?? null; }
  /** Re-run the pose (e.g. after a mechanic changed state) and keep animating while needed. */
  poke() { this.kick(); }
  addHitTarget(o: THREE.Object3D) { this.hitTargets.push(o); }

  // ── motion ─────────────────────────────────────────────────────────
  private running = false;
  private kick() {
    if (this.running) return;
    this.running = true;
    let prev = this.p.value;
    this.stage.animate((dt) => {
      let moving = false;
      if (this.tween) {
        const tw = this.tween;
        // the first frame's dt can be slightly negative, and a frame that mounts the destination's
        // spreads can be long: clamp, so the flip neither steps back nor skips ahead
        tw.t = Math.min(1, tw.t + THREE.MathUtils.clamp(dt, 0, 0.05) / tw.dur);
        this.p.snap(THREE.MathUtils.lerp(tw.from, tw.to, tw.ease(tw.t)));
        if (tw.t >= 1) this.tween = null; else moving = true;
      } else if (!this.dragging) {
        moving = this.p.step(dt) || moving;
      } else moving = true;
      const vel = dt > 0 ? (this.p.value - prev) / dt : 0;
      this.lastBendVel = THREE.MathUtils.lerp(this.lastBendVel, vel, 0.3);
      prev = this.p.value;
      moving = this.layout(dt) || moving || Math.abs(this.lastBendVel) > 0.01;
      if (!moving) { this.lastBendVel = 0; this.layout(0); this.running = false; }
      return moving;
    });
  }

  /** Spring to a spread (or the closed cover with s = -1). */
  goTo(s: number, fast = false) {
    const to = THREE.MathUtils.clamp(s + 1, 0, this.maxP);
    if (reducedMotion()) { this.p.snap(to); this.layout(0); this.stage.invalidate(); return; }
    // A turn already flying is re-aimed from where the page is: the spring target alone would be
    // overwritten by the tween. Re-aimed, it starts at speed (ease-out) instead of stalling.
    if (fast || this.tween) {
      const pages = Math.abs(to - this.p.value);
      this.tween = { from: this.p.value, to, t: 0, dur: Math.max(0.35, pages * 0.09 + 0.25), ease: this.tween ? easeOutCubic : easeInOutCubic };
    } else this.p.target = to;
    this.kick();
  }

  setP(v: number) { this.p.snap(v); this.layout(0); this.stage.invalidate(); }

  // ── input ──────────────────────────────────────────────────────────
  private ray = new THREE.Raycaster();
  pick(clientX: number, clientY: number): THREE.Intersection | null {
    const r = this.stage.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.stage.camera);
    // a target counts only if it and every ancestor are shown: neighbouring spreads stay mounted
    // with their rig groups hidden, and their pop-ups must not catch taps meant for this one
    const shown = (o: THREE.Object3D | null) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    const hits = this.ray.intersectObjects(this.hitTargets.filter(shown), false);
    return hits[0] ?? null;
  }

  private bindInput() {
    const el = this.stage.canvas;
    let start: { x: number; y: number; t: number; p: number } | null = null;
    let mode: 'none' | 'page' | 'mech' | 'swipe' = 'none';
    let mech: DragHandler | null = null;
    let startHit: THREE.Intersection | null = null;
    const samples: { y: number; x: number; t: number }[] = [];

    el.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) return;
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or already released pointer */ }
      start = { x: e.clientX, y: e.clientY, t: performance.now(), p: this.p.value };
      mode = 'none'; mech = null; samples.length = 0;
      startHit = this.pick(e.clientX, e.clientY);
      // touching the book mid-flip hands the flip to the spring, at its speed, so it still lands
      if (this.tween) { this.p.target = this.tween.to; this.p.velocity = this.lastBendVel; this.tween = null; this.kick(); }
    });
    el.addEventListener('pointermove', (e) => {
      if (!start || !e.isPrimary) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      samples.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      if (samples.length > 6) samples.shift();
      if (mode === 'none' && Math.hypot(dx, dy) > 8) {
        const h = startHit?.object.userData.hit as Hit | undefined;
        mech = h && this.onDragStart ? this.onDragStart(h, startHit!) : null;
        mode = mech ? 'mech' : Math.abs(dy) >= Math.abs(dx) ? 'page' : 'none';
        if (mode === 'page') { this.dragging = true; this.kick(); }
      }
      // a clear sideways stroke no mechanism took is a page turn, decided on release
      if (mode === 'none' && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) mode = 'swipe';
      if (mode === 'mech') mech!.move(dx, dy, e.clientX, e.clientY);
      if (mode === 'page') {
        const h = el.clientHeight;
        // resistance near the ends of travel
        let p = start.p + dy / (h * 0.45);
        if (p < 0) p *= 0.3;
        if (p > this.maxP) p = this.maxP + (p - this.maxP) * 0.3;
        this.p.snap(p);
      }
    });
    const up = (e: PointerEvent) => {
      if (!start || !e.isPrimary) return;
      const first = samples[0], last = samples[samples.length - 1];
      const dt = first && last && last.t > first.t ? (last.t - first.t) / 1000 : 1;
      const vy = first && last ? (last.y - first.y) / dt : 0, vx = first && last ? (last.x - first.x) / dt : 0;
      if (mode === 'mech') mech!.end(vx, vy);
      else if (mode === 'page') {
        this.dragging = false;
        const vp = vy / (el.clientHeight * 0.45);
        const p = this.p.value;
        const base = Math.floor(start.p + 1e-6);
        let target: number;
        if (p < 1 && start.p < 1) target = p + vp * 0.2 > 0.35 ? 1 : 0; // cover: closes again below the threshold
        else target = Math.round(p + THREE.MathUtils.clamp(vp * 0.25, -0.6, 0.6));
        // closing the book from the map takes a real pull past 0.65 (mirror of the 0.35 opening
        // threshold), not just a flick: a slight upward swipe springs back open
        if (target === 0 && start.p >= 1 && !(p < 0.65 && p + vp * 0.2 < 0.65)) target = 1;
        target = THREE.MathUtils.clamp(target, Math.max(0, base - 1), Math.min(this.maxP, base + 1));
        this.p.velocity = vp;
        this.p.target = target;
        if (reducedMotion()) this.p.snap(target);
        if (Math.round(target) !== Math.round(start.p)) navigator.vibrate?.(8);
        this.kick();
      } else {
        const dx = e.clientX - start.x;
        // right-to-left = forward; a sideways flick never closes the book from the map (the cover needs a real pull)
        if (mode === 'swipe' && Math.abs(dx) > 40) { if (!(dx > 0 && this.heading <= 0)) this.goTo(this.heading + (dx < 0 ? 1 : -1)); }
        else if (Math.hypot(dx, e.clientY - start.y) <= 8) {
          const hit = startHit;
          this.onTap?.((hit?.object.userData.hit as Hit) ?? (hit?.object.userData.leaf ? { type: 'page', leaf: hit.object.userData.leaf } : null), hit);
        }
      }
      // whatever the gesture did, never leave the page parked between spreads (a snapped, fractional target)
      if (mode !== 'page' && !this.tween && !Number.isInteger(this.p.target)) { this.p.target = Math.round(this.p.value); this.kick(); }
      start = null; mode = 'none';
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);

    // keyboard: arrows turn pages
    window.addEventListener('keydown', (e) => {
      // only text fields keep the arrows; a focused button (e.g. › after a click) must not swallow them
      if ((e.target as HTMLElement)?.closest?.('input,textarea')) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'ArrowRight') { this.goTo(this.heading + 1); e.preventDefault(); }
      if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'ArrowLeft') { this.goTo(this.heading - 1); e.preventDefault(); }
    });
  }

  /** Index of the leaf face hit, as spread/face. */
  faceOf(i: THREE.Intersection): { spread: number; face: 'floor' | 'wall' } | null {
    const leaf = i.object.userData.leaf as Leaf | undefined;
    if (!leaf) return null;
    return i.object === leaf.back ? { spread: leaf.index, face: 'floor' } : { spread: leaf.index - 1, face: 'wall' };
  }
}
