// Named camera views. World is Z up, mm. "Front" looks along +Y (from -Y).
import { type Vec3, add3, norm3, scale3 } from './vec';

export type ViewName = 'top' | 'front' | 'right' | 'iso';

/**
 * Unit vector from the target towards the camera. The camera's up is always
 * +Z; the top view is tilted a hair towards -Y so X points right and the
 * orbit controls never hit the pole.
 */
export function viewDirection(name: ViewName): Vec3 {
  switch (name) {
    case 'top':
      return norm3([0, -1e-4, 1]);
    case 'front':
      return [0, -1, 0];
    case 'right':
      return [1, 0, 0];
    case 'iso':
      return norm3([1, -1.2, 0.9]);
  }
}

/**
 * Camera distance so a sphere of `radius` fits a perspective view with
 * vertical field of view `fovDeg` and the given aspect (width / height).
 */
export function fitDistance(radius: number, fovDeg: number, aspect: number): number {
  const vHalf = (fovDeg * Math.PI) / 360;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const half = Math.min(vHalf, hHalf);
  return radius / Math.sin(half);
}

/** Camera position for a named view of a target. */
export function viewPosition(name: ViewName, target: Vec3, distance: number): Vec3 {
  return add3(target, scale3(viewDirection(name), distance));
}
