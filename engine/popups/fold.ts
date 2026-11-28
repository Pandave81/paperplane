// Pop-up fold mechanics as pure functions of the two page directions.
// Book space: spine along X through the origin. A leaf at angle α points
// (in the Y/Z cross-section) along dir(α) = (0, sin α, -cos α):
//   α = 0 → lying away from the camera (closed book), π/2 → standing,
//   π → lying toward the camera (the floor of an open 90° spread).
import * as THREE from 'three';

const X = new THREE.Vector3(1, 0, 0);

export function dir(alpha: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(0, Math.sin(alpha), -Math.cos(alpha));
}

/** Rotation that maps leaf-local +Y (extent) onto dir(α), keeping +X on the spine. */
export function leafQuat(alpha: number, out = new THREE.Quaternion()): THREE.Quaternion {
  return out.setFromAxisAngle(X, alpha - Math.PI / 2);
}

/**
 * Parallel (box) fold. A panel glued on page A at distance d from the spine
 * stays parallel to page B: its base pivot is d·a (+ x along the spine) and it
 * shares page B's orientation. A strut at height s, parallel to page A, links
 * it back to page B — together they form the flat-foldable parallelogram.
 */
export function parallelPose(a: THREE.Vector3, qB: THREE.Quaternion, d: number, x: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
  pos.copy(a).multiplyScalar(d).addScaledVector(X, x);
  quat.copy(qB);
}

export function strutPose(b: THREE.Vector3, qA: THREE.Quaternion, s: number, x: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
  pos.copy(b).multiplyScalar(s).addScaledVector(X, x);
  quat.copy(qA);
}

/**
 * V-fold crease direction. Each half of the card is glued along a line on its
 * page (unit directions gA, gB, both through the same spine point). The crease
 * keeps the angles it had in the flat design: c·gA = cosA, c·gB = cosB, |c| = 1.
 * Returns null when the configuration is not reachable (design not flat-foldable).
 */
export function vFoldCrease(gA: THREE.Vector3, gB: THREE.Vector3, cosA: number, cosB: number, up: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 | null {
  const k = gA.dot(gB);
  const det = 1 - k * k;
  if (det < 1e-6) return out.copy(gA); // pages coincide (closed): crease lies flat along the glue line
  const x = (cosA - k * cosB) / det;
  const y = (cosB - k * cosA) / det;
  const inPlane = new THREE.Vector3().copy(gA).multiplyScalar(x).addScaledVector(gB, y);
  const z2 = 1 - inPlane.lengthSq();
  if (z2 < -1e-4) return null;
  const n = new THREE.Vector3().crossVectors(gA, gB).normalize();
  if (n.dot(up) < 0) n.negate();
  return out.copy(inPlane).addScaledVector(n, Math.sqrt(Math.max(0, z2)));
}

/** Rigid frame for a V-fold half: glue line g, crease c → rotation of the half's (u=g, v=c⊥) plane. */
export function vFoldHalfQuat(g: THREE.Vector3, c: THREE.Vector3, out = new THREE.Quaternion()): THREE.Quaternion {
  const e1 = g.clone().normalize();
  const e2 = c.clone().addScaledVector(e1, -c.dot(e1)).normalize();
  const e3 = new THREE.Vector3().crossVectors(e1, e2);
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(e1, e2, e3));
}

/** Smoothstep-shaped local opening for staggered panels, with an optional overshoot. */
export function staggered(theta: number, thetaMax: number, delay: number, overshoot: number): number {
  const t = THREE.MathUtils.clamp((theta / thetaMax - delay) / (1 - delay), 0, 1);
  const eased = t * t * (3 - 2 * t);
  return eased + overshoot * Math.sin(Math.PI * t) * t; // bulges past 1 near the end, settles at 1
}
