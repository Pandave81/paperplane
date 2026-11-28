// Renderer, scene, camera, the desk and its lamp. Renders on demand:
// call stage.invalidate() whenever something moved; animators registered with
// stage.animate() keep the loop alive while they return true.
import * as THREE from 'three';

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
  onResize: ((w: number, h: number) => void) | null = null;
  beforeRender: (() => void) | null = null;

  readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, deskColor: string) {
    this.canvas = canvas;
    this.quality = detectQuality();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.quality.dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const desk = new THREE.Color(deskColor);
    this.scene.background = desk.clone().multiplyScalar(0.55);
    this.scene.fog = new THREE.Fog(this.scene.background as THREE.Color, 4, 9);

    // Lamp: warm key light from upper-left-front, soft shadows on a tight frustum.
    this.lamp.position.set(-1.4, 3.2, 2.2);
    this.lamp.castShadow = this.quality.shadows;
    this.lamp.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap);
    const sc = this.lamp.shadow.camera;
    sc.left = -1.1; sc.right = 1.1; sc.top = 1.1; sc.bottom = -1.1; sc.near = 1; sc.far = 7;
    this.lamp.shadow.bias = -0.0004;
    this.lamp.shadow.normalBias = 0.015;
    this.lamp.shadow.radius = 4;
    this.scene.add(this.lamp, this.lamp.target);
    this.scene.add(new THREE.HemisphereLight(0xfff6ea, 0x9a8670, 0.95));

    this.scene.add(makeDesk(desk));

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas);
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.onResize?.(w, h);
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
    if (this.dirty) {
      this.beforeRender?.();
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
    if (this.animators.size) requestAnimationFrame(this.frame);
    else this.running = false;
  };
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
