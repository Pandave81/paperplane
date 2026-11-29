// Sky page for the diorama look: gradient, sun or moon with a glow, soft
// clouds and stars that come out at night. Unlit: the sky is its own light.
import * as THREE from 'three';
import type { Resolved } from '../core/tod.ts';

export function skyMaterial(aspect: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() }, uSun: { value: new THREE.Color() },
      uSunPos: { value: new THREE.Vector2(0.7, 0.7) }, uNight: { value: 0 }, uAspect: { value: aspect },
      uPaper: { value: 0 }, // paper craft: the sun and the clouds are cards in front of the sky, not painted on it
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uBottom, uSun; uniform vec2 uSunPos; uniform float uNight, uAspect, uPaper;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float cloud(vec2 p, vec2 c, vec2 r) { vec2 d = (p - c) / r; return smoothstep(1.0, 0.55, dot(d, d)); }
      // disc of radius r at distance d, edge antialiased over about one screen pixel
      float disc(float d, float r) { float aa = fwidth(d); return smoothstep(r + aa, r - aa, d); }
      void main() {
        vec2 p = vec2(vUv.x * uAspect, vUv.y);
        vec3 col = mix(uBottom, uTop, smoothstep(0.0, 1.0, vUv.y));
        vec2 s = vec2(uSunPos.x * uAspect, uSunPos.y);
        float d = distance(p, s);
        float r = mix(0.075, 0.055, uNight);
        // stars: one chance per cell, a round soft dot 1–3 px across at a random spot in it,
        // kept out of the moon and its glow
        float px = length(fwidth(p)) * 0.7071;                                     // sky units per pixel
        // (cells of ~7 px on a phone; the dot stays near the middle so no cell edge clips it)
        vec2 g = floor(p * 40.0);
        vec2 c = (g + 0.35 + 0.3 * vec2(hash(g + 1.7), hash(g + 5.3))) / 40.0;
        float rad = mix(0.5, 1.5, hash(g + 9.1)) * px;
        float st = step(0.925, hash(g)) * smoothstep(rad + px, rad - px * 0.5, distance(p, c));
        st *= smoothstep(0.25, 0.6, vUv.y) * smoothstep(r * 3.0, r * 4.5, d) * uNight;
        col += vec3(st) * (0.6 + 0.4 * hash(g + 3.1));
        col += uSun * smoothstep(r * 4.5, r, d) * mix(0.35, 0.18, uNight);          // glow
        // sun disc by day; at night the moon is that disc minus an offset one: a clean crescent
        float body = disc(d, r) * (1.0 - uNight * disc(distance(p, s + vec2(r * 0.55, r * 0.25)), r));
        col = mix(col, uSun, body * mix(1.0, uNight, uPaper));
        // clouds: white by day, dusky violet at night
        float cl = max(max(cloud(p, vec2(0.18 * uAspect, 0.80), vec2(0.17, 0.035)), cloud(p, vec2(0.27 * uAspect, 0.84), vec2(0.1, 0.03))),
                       max(cloud(p, vec2(0.52 * uAspect, 0.88), vec2(0.12, 0.025)), cloud(p, vec2(0.38 * uAspect, 0.66), vec2(0.09, 0.02))));
        col = mix(col, mix(vec3(1.0), uTop * 1.5, uNight), cl * mix(0.5, 0.35, uNight) * (1.0 - uPaper));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

export function applySky(m: THREE.ShaderMaterial, s: Resolved) {
  m.uniforms.uTop.value.copy(s.skyTop);
  m.uniforms.uBottom.value.copy(s.skyBottom);
  m.uniforms.uSun.value.copy(s.sun);
  m.uniforms.uSunPos.value.set(s.sunX, s.sunY);
  m.uniforms.uNight.value = s.night;
}
