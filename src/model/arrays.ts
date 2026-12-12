// Arrays: copies of objects in a line or around a circle. The copies are
// ordinary objects (no live link), so they can be edited one by one.
import * as THREE from 'three';
import type { Vec3 } from '../geom/vec';
import { clean, withMatrix, objMatrix, type Axis } from '../geom/transform';
import type { Obj } from './types';
import { reId } from './doc';

export interface LineArray {
  kind: 'line';
  /** Total number including the originals. */
  count: number;
  axis: Axis;
  /** Distance between neighbours along the axis (negative: the other way). */
  spacing: number;
}

export interface CircleArray {
  kind: 'circle';
  /** Total number including the originals. */
  count: number;
  /** Degrees covered: 360 spreads the copies evenly round a full circle. */
  angle: number;
  /** Centre of the circle on the floor (the level's x, y); the axis is vertical. */
  center: [number, number];
  /** Turn each copy with the circle (or only move it). */
  turn: boolean;
}

export type ArraySpec = LineArray | CircleArray;

export const MAX_ARRAY_COUNT = 200;

/** Angle between neighbours: a full circle shares the gap; a partial arc puts copies at both ends. */
export function arrayStepDeg(spec: CircleArray): number {
  const n = Math.max(2, spec.count);
  return Math.abs(spec.angle) >= 360 ? 360 / n : spec.angle / (n - 1);
}

/** The new copies for an array of the given objects (the originals stay as they are). */
export function arrayCopies(objs: Obj[], ids: Iterable<string>, spec: ArraySpec): Obj[] {
  const set = new Set(ids);
  const originals = objs.filter((o) => set.has(o.id));
  const n = Math.min(MAX_ARRAY_COUNT, Math.max(1, Math.round(spec.count)));
  const out: Obj[] = [];
  for (let i = 1; i < n; i++) {
    for (const o of originals) out.push(reId(placeCopy(structuredClone(o), spec, i)));
  }
  return out;
}

function placeCopy(o: Obj, spec: ArraySpec, i: number): Obj {
  if (spec.kind === 'line') {
    const pos = [...o.pos] as Vec3;
    const a = 'xyz'.indexOf(spec.axis);
    pos[a] = clean(pos[a] + spec.spacing * i);
    return { ...o, pos };
  }
  const deg = arrayStepDeg(spec) * i;
  const c = new THREE.Vector3(spec.center[0], spec.center[1], 0);
  const turn = new THREE.Matrix4().makeRotationZ((deg * Math.PI) / 180);
  if (spec.turn) {
    // Rotate the whole placement about the vertical axis through the centre.
    const m = new THREE.Matrix4()
      .makeTranslation(c.x, c.y, 0)
      .multiply(turn)
      .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, 0));
    return withMatrix(o, m.multiply(objMatrix(o)));
  }
  const p = new THREE.Vector3(...o.pos).sub(c).applyMatrix4(turn).add(c);
  return { ...o, pos: [clean(p.x), clean(p.y), clean(p.z)] };
}
