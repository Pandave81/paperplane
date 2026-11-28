import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { dir, leafQuat, parallelPose, staggered, strutPose, vFoldCrease } from './fold.ts';

const close = (a: THREE.Vector3, b: THREE.Vector3) => expect(a.distanceTo(b)).toBeLessThan(1e-9);

describe('leaf orientation', () => {
  it('maps leaf-local +Y onto dir(α)', () => {
    for (const a of [0, 0.4, Math.PI / 2, 2.5, Math.PI]) {
      close(new THREE.Vector3(0, 1, 0).applyQuaternion(leafQuat(a)), dir(a));
    }
  });
  it('closed book points away from the camera, open floor toward it', () => {
    close(dir(0), new THREE.Vector3(0, 0, -1));
    close(dir(Math.PI), new THREE.Vector3(0, 0, 1));
  });
});

describe('parallel fold', () => {
  it('panel + strut close the parallelogram at every angle', () => {
    const d = 0.3, s = 0.05, x = 0.1;
    for (const theta of [0.01, 0.6, Math.PI / 2]) {
      const aA = Math.PI, aB = Math.PI - theta;
      const a = dir(aA), b = dir(aB);
      const pPos = new THREE.Vector3(), pQ = new THREE.Quaternion(), sPos = new THREE.Vector3(), sQ = new THREE.Quaternion();
      parallelPose(a, leafQuat(aB), d, x, pPos, pQ);
      strutPose(b, leafQuat(aA), s, x, sPos, sQ);
      // the panel's point at height s must meet the strut's far end at length d
      const panelAtS = new THREE.Vector3(0, s, 0).applyQuaternion(pQ).add(pPos);
      const strutEnd = new THREE.Vector3(0, d, 0).applyQuaternion(sQ).add(sPos);
      close(panelAtS, strutEnd);
    }
  });
  it('lies flat when the spread is closed', () => {
    const pos = new THREE.Vector3(), q = new THREE.Quaternion();
    parallelPose(dir(Math.PI), leafQuat(Math.PI), 0.3, 0, pos, q);
    close(new THREE.Vector3(0, 1, 0).applyQuaternion(q), dir(Math.PI));
  });
});

describe('v-fold', () => {
  it('crease keeps its design angles to both glue lines', () => {
    const up = new THREE.Vector3(0, 1, 0);
    const gA0 = new THREE.Vector3(1, 0, 0);
    const cosA = Math.cos(1.0), cosB = Math.cos(1.0);
    for (const theta of [0.5, 1.2, Math.PI / 2]) {
      const gA = gA0.clone(); // glue lines run along the spine side of each page
      const gB = new THREE.Vector3(Math.cos(0.3), 0, 0).addScaledVector(dir(Math.PI - theta), Math.sin(0.3)).normalize();
      const c = vFoldCrease(gA, gB, cosA, cosB, up);
      if (!c) continue;
      expect(Math.abs(c.length() - 1)).toBeLessThan(1e-6);
      expect(Math.abs(c.dot(gA) - cosA)).toBeLessThan(1e-6);
      expect(Math.abs(c.dot(gB) - cosB)).toBeLessThan(1e-6);
    }
  });
});

describe('stagger', () => {
  it('is 0 when closed and settles at 1 when open', () => {
    expect(staggered(0, Math.PI / 2, 0.1, 0.08)).toBe(0);
    expect(staggered(Math.PI / 2, Math.PI / 2, 0.1, 0.08)).toBeCloseTo(1, 9);
  });
});
