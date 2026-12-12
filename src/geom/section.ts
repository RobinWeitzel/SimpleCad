// Section view: a plane across one axis that cuts away part of the scene.
import * as THREE from 'three';
import type { Axis } from './transform';

export interface Section {
  axis: Axis;
  /** Where the plane crosses the axis (world mm). */
  at: number;
  /** Keep the other side. */
  flip: boolean;
}

/**
 * The clipping plane: three.js keeps points where distanceToPoint ≥ 0. By
 * default the part nearer the 3D view's camera goes (y below `at`, x and z
 * above it), so the cut faces you.
 */
export function sectionPlane(s: Section): THREE.Plane {
  const i = 'xyz'.indexOf(s.axis);
  const keep = (s.axis === 'y' ? 1 : -1) * (s.flip ? -1 : 1);
  return new THREE.Plane(new THREE.Vector3().setComponent(i, keep), -keep * s.at);
}

/** Is a point on the kept side (or there is no section)? */
export function isKept(plane: THREE.Plane | null, p: THREE.Vector3): boolean {
  return !plane || plane.distanceToPoint(p) >= -1e-6;
}
