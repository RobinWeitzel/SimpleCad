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

/**
 * Floor axes for arrow keys, as seen by a camera looking along `forward`:
 * `right` is the ±X/±Y axis closest to screen-right, `away` the one closest
 * to straight ahead (screen-up in the top view).
 */
export function screenAxes(forward: Vec3): { right: Vec3; away: Vec3 } {
  // Seen from straight above or below, the camera's up (−Y tilt in the
  // top view) decides: treat it as looking along +Y.
  const [fx, fy] = Math.hypot(forward[0], forward[1]) < 1e-9 ? [0, 1] : [forward[0], forward[1]];
  const axis = (x: number, y: number): Vec3 => (Math.abs(x) >= Math.abs(y) ? [Math.sign(x), 0, 0] : [0, Math.sign(y), 0]);
  return { right: axis(fy, -fx), away: axis(fx, fy) };
}

/**
 * Near and far clip distances for a perspective camera `distance` from
 * what it looks at. Depth precision depends mostly on the near plane, so
 * it moves out as the camera zooms out (a fixed 1 mm near plane made
 * faces flicker far away), staying small enough for close-ups.
 */
export function clipPlanes(distance: number): { near: number; far: number } {
  return {
    near: Math.min(50, Math.max(0.1, distance / 100)),
    far: Math.max(1e4, distance * 20),
  };
}
