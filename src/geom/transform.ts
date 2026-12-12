// Object placement math: local boxes, world bounds, resizing from one side,
// rotating in world axes, orienting onto faces. Pure (three.js math only).
import * as THREE from 'three';
import type { Vec3 } from './vec';
import type { GroupObj, Obj, ShapeObj } from '../model/types';
import { SHAPES, normalizeParams, shapeBottom, shapeSize } from '../model/shapes';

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
  return shapeSize(o.kind, o.params);
}

/**
 * The object's box in its own frame. For a group: the bounds of its shown
 * solid children (holes only take material away), else of its shown
 * children, else of all of them.
 */
export function localBox(o: Obj): THREE.Box3 {
  if (o.kind === 'group') {
    const box = new THREE.Box3();
    const shown = o.children.filter((c) => !c.hidden);
    const solids = shown.filter((c) => c.mode === 'solid');
    for (const c of solids.length ? solids : shown.length ? shown : o.children) box.union(worldBox(c));
    return box;
  }
  const [x, y, z] = extents(o);
  const z0 = shapeBottom(o.kind, o.params);
  return new THREE.Box3(new THREE.Vector3(-x / 2, -y / 2, z0), new THREE.Vector3(x / 2, y / 2, z0 + z));
}

/**
 * Axis-aligned bounds in the parent's frame ("world" at the top level) of
 * the transformed local box.
 */
export function worldBox(o: Obj): THREE.Box3 {
  return localBox(o).applyMatrix4(objMatrix(o));
}

/** Bounds of several objects together. */
export function boxOf(objs: Obj[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const o of objs) box.union(worldBox(o));
  return box;
}

/** Set an object's pos/rot from a rigid matrix. */
export function withMatrix<T extends Obj>(o: T, m: THREE.Matrix4): T {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  m.decompose(p, q, new THREE.Vector3());
  return { ...o, pos: [clean(p.x), clean(p.y), clean(p.z)], rot: rotFromQuat(q) };
}

/** Reflection across the plane through `c` perpendicular to `axis`. */
function reflection(axis: Axis, c: THREE.Vector3): THREE.Matrix4 {
  const s = new THREE.Vector3(1, 1, 1).setComponent(AXIS_INDEX[axis], -1);
  const t = new THREE.Vector3().setComponent(AXIS_INDEX[axis], 2 * c.getComponent(AXIS_INDEX[axis]));
  return new THREE.Matrix4().makeScale(s.x, s.y, s.z).setPosition(t);
}

const FLIP_X = new THREE.Matrix4().makeScale(-1, 1, 1);

/**
 * Mirror an object across the plane through `c` (default: its own centre)
 * perpendicular to a parent-frame axis.
 *
 * Every shape is symmetric across its own x = 0 plane, so a mirrored shape
 * is the same shape with a proper (non-reflecting) transform M' = S·M·Fx.
 * A group gets the same transform, and its children are mirrored across
 * the group's own x = 0 plane, recursively.
 */
export function mirrorObj(o: Obj, axis: Axis, c?: THREE.Vector3): Obj {
  const center = c ?? worldBox(o).getCenter(new THREE.Vector3());
  const m = reflection(axis, center).multiply(objMatrix(o)).multiply(FLIP_X);
  const out = withMatrix(o, m);
  if (o.kind === 'mesh') {
    // Not symmetric like the built-in shapes: mirror the mesh itself too.
    const { flip: _, ...rest } = out as ShapeObj;
    return o.flip ? rest : { ...rest, flip: true };
  }
  if (o.kind !== 'group') return out;
  return { ...(out as GroupObj), children: o.children.map((ch) => mirrorObj(ch, 'x', new THREE.Vector3())) };
}

/**
 * Resize along a local axis from one side (+1 or -1), keeping the opposite
 * side where it is. Height is always measured up from the base.
 */
export function resize(o: ShapeObj, axis: Axis, side: 1 | -1, size: number): ShapeObj {
  const shape = SHAPES[o.kind];
  const key = shape.axes[axis];
  const p = normalizeParams(o.kind, o.params);
  const old = extents(o)[AXIS_INDEX[axis]];
  // Scale the parameter (and any linked ones) in proportion to the extent,
  // which isn't always the parameter itself (e.g. a polygon's corners stick
  // out past its across-flats; a cone may be wider at the top).
  const f = old > 0 ? size / old : 1;
  const params = { ...o.params };
  for (const k of [key, ...(shape.linked?.[key] ?? [])]) {
    const def = shape.params.find((d) => d.key === k)!;
    params[k] = clean(Math.min(def.max, Math.max(def.min, p[k] * f)));
  }
  const next = shapeSize(o.kind, params)[AXIS_INDEX[axis]];
  const shift = new THREE.Vector3();
  if (axis !== 'z') shift.setComponent(AXIS_INDEX[axis], (side * (next - old)) / 2);
  shift.applyQuaternion(quatFromRot(o.rot));
  return {
    ...o,
    params,
    pos: [clean(o.pos[0] + shift.x), clean(o.pos[1] + shift.y), clean(o.pos[2] + shift.z)],
  };
}

/**
 * Rotate by `deg` about a world axis through the object's centre, keeping
 * the bottom at the same height (so a shape on the floor stays on it).
 */
export function rotateWorld<T extends Obj>(o: T, axis: Axis, deg: number): T {
  const before = worldBox(o);
  const center = before.getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3().setComponent(AXIS_INDEX[axis], 1);
  const q = new THREE.Quaternion().setFromAxisAngle(dir, deg * DEG);
  const rot = rotFromQuat(q.clone().multiply(quatFromRot(o.rot)));
  const pos = new THREE.Vector3(...o.pos).sub(center).applyQuaternion(q).add(center);
  const turned: T = { ...o, rot, pos: [pos.x, pos.y, pos.z] };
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

/**
 * Vertical plane facing a view direction (its horizontal part) through a
 * point; null when looking straight down or up.
 */
export function facingPlane(viewDir: THREE.Vector3, through: THREE.Vector3): THREE.Plane | null {
  const n = new THREE.Vector3(viewDir.x, viewDir.y, 0);
  if (n.lengthSq() < 1e-8) return null;
  return new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), through);
}

/**
 * Where a ray crosses the vertical plane through `target` facing the view,
 * dropped to the floor (z = 0). Stands in for the floor point when the ray
 * runs (nearly) parallel to the floor, as in front and side views.
 */
export function floorBelowRay(ray: THREE.Ray, viewDir: THREE.Vector3, target: THREE.Vector3): THREE.Vector3 | null {
  const plane = facingPlane(viewDir, target);
  const p = plane && ray.intersectPlane(plane, new THREE.Vector3());
  return p ? p.setZ(0) : null;
}
