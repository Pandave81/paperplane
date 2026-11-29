// Renderer, scene, camera, the desk and its lamp. Renders on demand:
// call stage.invalidate() whenever something moved; animators registered with
// stage.animate() keep the loop alive while they return true.
import * as THREE from 'three';
import type { Look } from '../types.ts';
import { craft } from '../book/layout.ts';

export type Animator = (dt: number, now: number) => boolean; // return true while still moving

export interface Quality { dpr: number; shadowMap: number; shadows: boolean }

export function detectQuality(): Quality {
  const mobile = matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency ?? 4;
  const low = cores <= 4 && mobile;
  return {
    dpr: Math.min(devicePixelRatio, low ? 1.5 : 2),
    shadowMap: mobile ? 1024 : 2048,
    shadows: !low,
  };
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 30);
  readonly lamp = new THREE.DirectionalLight(0xfff1dc, 2.6);
  readonly quality: Quality;
  private animators = new Set<Animator>();
  private dirty = true;
  private running = false;
  private last = 0;
  /** Paper craft: the frame goes through an ambient-occlusion pass (creases between the cards go dark). */
  private composer: { render(): void; setSize(w: number, h: number): void; setPixelRatio(r: number): void } | null = null;
  private ao: { enabled: boolean; blendIntensity: number } | null = null;
  private aoK = 0; // the occlusion pass rests while things move (it is the costly one) and fades back in when they stop
  onResize: ((w: number, h: number) => void) | null = null;
  beforeRender: (() => void) | null = null;

  readonly canvas: HTMLCanvasElement;

  readonly look: Look | null;
  hemi: THREE.HemisphereLight | null = null;
  ambient: THREE.AmbientLight | null = null;

  constructor(canvas: HTMLCanvasElement, deskColor: string, look: Look | null = null) {
    this.canvas = canvas;
    this.look = look;
    this.quality = detectQuality();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.quality.dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral keeps pastel hues true; ACES would grey them out.
    this.renderer.toneMapping = look ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = look ? 1.18 : 1.0;
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = look ? THREE.VSMShadowMap : THREE.PCFShadowMap;

    // Key light: the low sun of a golden hour (diorama) or a desk lamp.
    this.lamp.position.set(-1.6, 2.4, 1.9);
    this.lamp.castShadow = this.quality.shadows;
    this.lamp.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap);
    const sc = this.lamp.shadow.camera;
    sc.left = -0.9; sc.right = 0.9; sc.top = 0.9; sc.bottom = -0.9; sc.near = 1; sc.far = 6;
    this.lamp.shadow.bias = look ? -0.0008 : -0.0004;
    this.lamp.shadow.normalBias = look ? 0.004 : 0.015;
    this.lamp.shadow.radius = look ? 9 : 4;
    this.lamp.shadow.blurSamples = 16;
    this.scene.add(this.lamp, this.lamp.target);

    if (look) {
      this.lamp.color.set(look.light);
      this.lamp.intensity = 2.6;
      this.hemi = new THREE.HemisphereLight(look.fill[0], look.fill[1], 1.1);
      this.ambient = new THREE.AmbientLight(0xffffff, 0.55); // lifts the shade side so pastels stay clean
      this.scene.add(this.hemi, this.ambient);
      this.scene.background = gradientTexture(look.background[0], look.background[1]);
    } else {
      const desk = new THREE.Color(deskColor);
      this.scene.background = desk.clone().multiplyScalar(0.55);
      this.scene.fog = new THREE.Fog(this.scene.background as THREE.Color, 4, 9);
      this.scene.add(new THREE.HemisphereLight(0xfff6ea, 0x9a8670, 0.95));
      this.scene.add(makeDesk(desk));
    }

    if (look && craft() && this.quality.shadows) void this.craftPasses();

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas);
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.onResize?.(w, h);
    this.invalidate();
  }

  private async craftPasses() {
    const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { OutputPass }] = await Promise.all([
      import('three/examples/jsm/postprocessing/EffectComposer.js'), import('three/examples/jsm/postprocessing/RenderPass.js'),
      import('three/examples/jsm/postprocessing/GTAOPass.js'), import('three/examples/jsm/postprocessing/OutputPass.js'),
    ]);
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, type: THREE.HalfFloatType }));
    composer.setPixelRatio(this.quality.dpr); composer.setSize(w, h);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const ao = new GTAOPass(this.scene, this.camera, w, h);
    ao.updateGtaoMaterial({ radius: 0.07, distanceExponent: 1.4, thickness: 1.2, scale: 1.25, samples: 16, distanceFallOff: 1, screenSpaceRadius: false });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 16 });
    ao.blendIntensity = 1;
    composer.addPass(ao);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.ao = ao;
    // printed overlays lie over the ground cards: the occlusion pass must see the cards, not the print
    const hide = (ao as unknown as { _overrideVisibility(): void })._overrideVisibility.bind(ao), cache = (ao as unknown as { _visibilityCache: THREE.Object3D[] })._visibilityCache;
    (ao as unknown as { _overrideVisibility(): void })._overrideVisibility = () => { hide(); this.scene.traverse((o) => { if (o.userData.noAO && o.visible) { o.visible = false; cache.push(o); } }); };
    this.invalidate();
  }

  invalidate() {
    this.dirty = true;
    this.kick();
  }

  animate(fn: Animator) {
    this.animators.add(fn);
    this.kick();
    return () => this.animators.delete(fn);
  }

  private kick() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    for (const fn of this.animators) {
      if (!fn(dt, now)) this.animators.delete(fn);
      this.dirty = true;
    }
    if (this.ao) {
      if (this.animators.size) this.aoK = 0;
      else if (this.aoK < 1) { this.aoK = Math.min(1, this.aoK + dt * 5); this.dirty = true; }
      this.ao.enabled = this.aoK > 0; this.ao.blendIntensity = this.aoK;
    }
    if (this.dirty) {
      this.beforeRender?.();
      if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    if (this.animators.size || (this.ao && this.aoK < 1)) requestAnimationFrame(this.frame);
    else this.running = false;
  };
}

/** Vertical screen-space gradient used as the scene background. */
function gradientTexture(top: string, bottom: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top); grad.addColorStop(1, bottom);
  g.fillStyle = grad; g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A dark, softly grained desk surface (procedural, no image assets).
function makeDesk(color: THREE.Color): THREE.Mesh {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = `#${color.getHexString()}`;
  g.fillRect(0, 0, size, size);
  // long soft grain streaks
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * size;
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,240,220'},${0.02 + Math.random() * 0.035})`;
    g.lineWidth = 0.5 + Math.random() * 2.5;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= size; x += 32) g.lineTo(x, y + Math.sin(x * 0.01 + i) * 3);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78, metalness: 0 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.012;
  mesh.receiveShadow = true;
  return mesh;
}
