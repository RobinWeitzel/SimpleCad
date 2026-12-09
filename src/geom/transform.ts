// Object placement math: local boxes, world bounds, resizing from one side,
// rotating in world axes, orienting onto faces. Pure (three.js math only).
import * as THREE from 'three';
import type { Vec3 } from './vec';
import type { ShapeObj } from '../model/types';
import { SHAPES, normalizeParams } from '../model/shapes';

const DEG = Math.PI / 180;
export type Axis = 'x' | 'y' | 'z';
export const AXES: Axis[] = ['x', 'y', 'z'];
const AXIS_INDEX: Record<Axis, number> = { x: 0, y: 1, z: 2 };

/** Round away float noise so stored numbers stay readable. */
export const clean = (v: number, digits = 6): number => {
  const r = Number(v.toFixed(digits));
  return Object.is(r, -0) ? 0 : r;
};

export function quatFromRot(rot: Vec3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG, 'XYZ'));
}

export function rotFromQuat(q: THREE.Quaternion): Vec3 {
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  return [clean(e.x / DEG, 4), clean(e.y / DEG, 4), clean(e.z / DEG, 4)];
}

export function objMatrix(o: { pos: Vec3; rot: Vec3 }): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(...o.pos), quatFromRot(o.rot), new THREE.Vector3(1, 1, 1));
}

/** Size along each local axis. */
export function extents(o: ShapeObj): Vec3 {
  const p = normalizeParams(o.kind, o.params);
  const a = SHAPES[o.kind].axes;
  return [p[a.x], p[a.y], p[a.z]];
}

/** The object's box in its own frame. */
export function localBox(o: ShapeObj): THREE.Box3 {
  const [x, y, z] = extents(o);
  return new THREE.Box3(new THREE.Vector3(-x / 2, -y / 2, 0), new THREE.Vector3(x / 2, y / 2, z));
}

/** World-aligned bounds of the transformed local box. */
export function worldBox(o: ShapeObj): THREE.Box3 {
  return localBox(o).applyMatrix4(objMatrix(o));
}

/**
 * Resize along a local axis from one side (+1 or -1), keeping the opposite
 * side where it is. Height is always measured up from the base.
 */
export function resize(o: ShapeObj, axis: Axis, side: 1 | -1, size: number): ShapeObj {
  const key = SHAPES[o.kind].axes[axis];
  const def = SHAPES[o.kind].params.find((d) => d.key === key)!;
  const next = Math.min(def.max, Math.max(def.min, size));
  const old = extents(o)[AXIS_INDEX[axis]];
  const shift = new THREE.Vector3();
  if (axis !== 'z') shift.setComponent(AXIS_INDEX[axis], (side * (next - old)) / 2);
  shift.applyQuaternion(quatFromRot(o.rot));
  return {
    ...o,
    params: { ...o.params, [key]: clean(next) },
    pos: [clean(o.pos[0] + shift.x), clean(o.pos[1] + shift.y), clean(o.pos[2] + shift.z)],
  };
}

/**
 * Rotate by `deg` about a world axis through the object's centre, keeping
 * the bottom at the same height (so a shape on the floor stays on it).
 */
export function rotateWorld(o: ShapeObj, axis: Axis, deg: number): ShapeObj {
  const before = worldBox(o);
  const center = before.getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3().setComponent(AXIS_INDEX[axis], 1);
  const q = new THREE.Quaternion().setFromAxisAngle(dir, deg * DEG);
  const rot = rotFromQuat(q.clone().multiply(quatFromRot(o.rot)));
  const pos = new THREE.Vector3(...o.pos).sub(center).applyQuaternion(q).add(center);
  const turned: ShapeObj = { ...o, rot, pos: [pos.x, pos.y, pos.z] };
  const dz = before.min.z - worldBox(turned).min.z;
  return { ...turned, pos: [clean(pos.x), clean(pos.y), clean(pos.z + dz)] };
}

/** Rotation that stands a shape on a face with the given outward normal. */
export function rotForNormal(n: Vec3): Vec3 {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...n).normalize());
  return rotFromQuat(q);
}

/** Closest point parameter on the line (p + t·d) to a ray. */
export function closestOnLine(p: THREE.Vector3, d: THREE.Vector3, ray: THREE.Ray): number | null {
  const w = p.clone().sub(ray.origin);
  const a = d.dot(d);
  const b = d.dot(ray.direction);
  const c = ray.direction.dot(ray.direction);
  const den = a * c - b * b;
  if (Math.abs(den) < 1e-9) return null; // looking along the line
  return (b * ray.direction.dot(w) - c * d.dot(w)) / den;
}
