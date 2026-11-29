// Paper: MeshStandardMaterial + fibre noise, a faint backlit rim, and an
// optional page-curl bend in the vertex shader (used by turning leaves).
import * as THREE from 'three';

export interface PaperUniforms {
  uGrain: { value: number };
  uBend: { value: number };
  uExtent: { value: number };
  uLift: { value: number };
}

export interface PaperOptions {
  map?: THREE.Texture | null;
  color?: THREE.ColorRepresentation;
  grain: number;
  bend?: boolean;
  extent?: number;
  side?: THREE.Side;
  /** Emissive share of the paper's own colour (0 = none): lifts faces that grazing light leaves grey. */
  lift?: number;
}

export function paperMaterial(o: PaperOptions): THREE.MeshStandardMaterial & { userData: { paper: PaperUniforms } } {
  const m = new THREE.MeshStandardMaterial({
    map: o.map ?? null,
    color: o.color ?? 0xffffff,
    roughness: 0.88,
    metalness: 0,
    side: o.side ?? THREE.FrontSide,
  });
  const u: PaperUniforms = { uGrain: { value: o.grain }, uBend: { value: 0 }, uExtent: { value: o.extent ?? 1 }, uLift: { value: o.lift ?? 0 } };
  m.userData.paper = u;
  const bend = !!o.bend;
  m.customProgramCacheKey = () => `paper-${bend ? 1 : 0}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uBend; uniform float uExtent; varying vec3 vPaperPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${bend ? `{
          float t = clamp(transformed.y / uExtent, 0.0, 1.0);
          transformed.z -= uBend * t * t * uExtent;
          transformed.y -= abs(uBend) * t * t * t * uExtent * 0.35;
        }` : ''}
        vPaperPos = position * 40.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uGrain; uniform float uLift; varying vec3 vPaperPos;
        float pHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float pNoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(pHash(i), pHash(i+vec3(1,0,0)), f.x), mix(pHash(i+vec3(0,1,0)), pHash(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(pHash(i+vec3(0,0,1)), pHash(i+vec3(1,0,1)), f.x), mix(pHash(i+vec3(0,1,1)), pHash(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float n = pNoise(vPaperPos) * 0.5 + pNoise(vPaperPos * 2.7) * 0.3 + pNoise(vPaperPos * 7.1) * 0.2;
          float fibre = pNoise(vec3(vPaperPos.x * 9.0, vPaperPos.y * 0.6, vPaperPos.z * 9.0));
          diffuseColor.rgb *= 1.0 + (n - 0.5) * 0.09 * uGrain - fibre * 0.03 * uGrain;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 V = normalize(vViewPosition);
          float rim = pow(1.0 - abs(dot(normalize(vNormal), V)), 3.0);
          // the lift follows the surface's own colour, so a ground tinted for the night stays dark
          totalEmissiveRadiance += diffuseColor.rgb * (rim * 0.06 + uLift);
        }`);
  };
  return m as typeof m & { userData: { paper: PaperUniforms } };
}

export function canvasTexture(canvas: HTMLCanvasElement, anisotropy = 4): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
