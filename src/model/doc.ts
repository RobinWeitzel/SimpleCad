// Pure document operations. Documents are never mutated: every op returns a
// new document that shares unchanged objects with the old one.
import type { Vec3 } from '../geom/vec';
import type { Doc, Obj, ShapeKind, ShapeObj } from './types';
import { SHAPES, defaultParams } from './shapes';
import * as THREE from 'three';
import type { GroupObj } from './types';
import { boxOf, objMatrix, withMatrix, worldBox, clean, type Axis } from '../geom/transform';


let counter = 0;
export function newId(): string {
  counter = (counter + 1) % 1e6;
  return Date.now().toString(36) + counter.toString(36) + Math.random().toString(36).slice(2, 6);
}

/** Pleasant, distinct colours handed out in turn to new objects. */
export const PALETTE = ['#4f86f7', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];

export function nextColor(doc: Doc): string {
  return PALETTE[doc.objects.length % PALETTE.length];
}

export function makeShape(kind: ShapeKind, pos: Vec3, color: string): ShapeObj {
  return { id: newId(), kind, params: defaultParams(kind), pos, rot: [0, 0, 0], mode: SHAPES[kind].defaultMode ?? 'solid', color };
}

export function findObj(doc: Doc, id: string): Obj | undefined {
  return doc.objects.find((o) => o.id === id);
}

export function addObjects(doc: Doc, objs: Obj[]): Doc {
  return { ...doc, objects: [...doc.objects, ...objs] };
}

export function removeObjects(doc: Doc, ids: Iterable<string>): Doc {
  const set = new Set(ids);
  return { ...doc, objects: doc.objects.filter((o) => !set.has(o.id)) };
}

/** Replace objects by id with `fn(obj)`; untouched objects are shared. */
export function updateObjects(doc: Doc, ids: Iterable<string>, fn: (o: Obj) => Obj): Doc {
  const set = new Set(ids);
  return { ...doc, objects: doc.objects.map((o) => (set.has(o.id) ? fn(o) : o)) };
}

/** Copies of objects with fresh ids, shifted by `offset`, added at the end. */
export function duplicateObjs(objs: Obj[], ids: Iterable<string>, offset: Vec3): { objs: Obj[]; ids: string[] } {
  const set = new Set(ids);
  const copies = objs
    .filter((o) => set.has(o.id))
    .map((o) => reId({ ...structuredClone(o), pos: [o.pos[0] + offset[0], o.pos[1] + offset[1], o.pos[2] + offset[2]] }));
  return { objs: [...objs, ...copies], ids: copies.map((c) => c.id) };
}

/** Set the colour of an object and, for groups, of every part. */
export function paint(o: Obj, color: string): Obj {
  return o.kind === 'group' ? { ...o, color, children: o.children.map((c) => paint(c, color)) } : { ...o, color };
}

function reId(o: Obj): Obj {
  return o.kind === 'group' ? { ...o, id: newId(), children: o.children.map(reId) } : { ...o, id: newId() };
}

// ── Levels (editing inside groups) ─────────────────────────
//
// A "path" is the list of group ids from the top level down to the group
// being edited; [] is the top level. Ops below work on one level's list.


/** The objects at a level, or null if the path no longer exists. */
export function levelObjects(doc: Doc, path: string[]): Obj[] | null {
  let objs = doc.objects;
  for (const id of path) {
    const g = objs.find((o) => o.id === id);
    if (!g || g.kind !== 'group') return null;
    objs = g.children;
  }
  return objs;
}

/** Replace the objects at a level, rebuilding the groups above it. */
export function setLevelObjects(doc: Doc, path: string[], objs: Obj[]): Doc {
  const rebuild = (list: Obj[], depth: number): Obj[] => {
    if (depth === path.length) return objs;
    return list.map((o) => (o.id === path[depth] && o.kind === 'group' ? { ...o, children: rebuild(o.children, depth + 1) } : o));
  };
  return { ...doc, objects: rebuild(doc.objects, 0) };
}

/** Apply a list operation to one level. */
export function editLevel(doc: Doc, path: string[], fn: (objs: Obj[]) => Obj[]): Doc {
  const objs = levelObjects(doc, path);
  if (!objs) return doc;
  const next = fn(objs);
  return next === objs ? doc : setLevelObjects(doc, path, next);
}

/** Matrix from a level's frame to the world. */
export function levelMatrix(doc: Doc, path: string[]): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  let objs = doc.objects;
  for (const id of path) {
    const g = objs.find((o) => o.id === id);
    if (!g || g.kind !== 'group') break;
    m.multiply(objMatrix(g));
    objs = g.children;
  }
  return m;
}

// ── List operations ────────────────────────────────────────

export function mapIds(objs: Obj[], ids: Iterable<string>, fn: (o: Obj) => Obj): Obj[] {
  const set = new Set(ids);
  return objs.map((o) => (set.has(o.id) ? fn(o) : o));
}

/**
 * Group objects: the group stands at the centre of their footprint on
 * their lowest point, unrotated; children keep their place in the world.
 */
export function groupObjs(objs: Obj[], ids: string[]): { objs: Obj[]; id: string } | null {
  const set = new Set(ids);
  const members = objs.filter((o) => set.has(o.id));
  if (members.length < 2) return null;
  // Stand on the solid parts (holes may poke out below), like localBox.
  const solids = members.filter((m) => m.mode === 'solid');
  const box = boxOf(solids.length ? solids : members);
  const c = box.getCenter(new THREE.Vector3());
  const pos: Vec3 = [clean(c.x), clean(c.y), clean(box.min.z)];
  const firstSolid = members.find((m) => m.mode === 'solid') ?? members[0];
  const group: GroupObj = {
    id: newId(), kind: 'group', pos, rot: [0, 0, 0], mode: 'solid', color: firstSolid.color,
    children: members.map((m) => ({ ...m, pos: [clean(m.pos[0] - pos[0]), clean(m.pos[1] - pos[1]), clean(m.pos[2] - pos[2])] })),
  };
  const at = objs.findIndex((o) => set.has(o.id));
  const rest = objs.filter((o) => !set.has(o.id));
  rest.splice(Math.min(at, rest.length), 0, group);
  return { objs: rest, id: group.id };
}

/** Ungroup: the children return to the parent level where they were. */
export function ungroupObjs(objs: Obj[], id: string): { objs: Obj[]; ids: string[] } | null {
  const i = objs.findIndex((o) => o.id === id);
  const g = objs[i];
  if (!g || g.kind !== 'group') return null;
  const gm = objMatrix(g);
  // A hole group turns all its parts into holes.
  const children = g.children.map((c) => withMatrix(g.mode === 'hole' ? { ...c, mode: 'hole' as const } : c, gm.clone().multiply(objMatrix(c))));
  const out = [...objs];
  out.splice(i, 1, ...children);
  return { objs: out, ids: children.map((c) => c.id) };
}

export type AlignAt = 'min' | 'mid' | 'max';

/** Align objects along a parent-frame axis to the first one's box. */
export function alignObjs(objs: Obj[], ids: string[], axis: Axis, at: AlignAt): Obj[] {
  if (ids.length < 2) return objs;
  const i = 'xyz'.indexOf(axis);
  const byId = new Map(objs.map((o) => [o.id, o]));
  const ref = byId.get(ids[0]);
  if (!ref) return objs;
  const pick = (b: THREE.Box3) => (at === 'min' ? b.min : at === 'max' ? b.max : b.getCenter(new THREE.Vector3())).getComponent(i);
  const target = pick(worldBox(ref));
  return mapIds(objs, ids.slice(1), (o) => {
    const d = target - pick(worldBox(o));
    const pos = [...o.pos] as Vec3;
    pos[i] = clean(pos[i] + d);
    return { ...o, pos };
  });
}

// ── Arrays ─────────────────────────────────────────────────

export type ArraySpec =
  | { kind: 'linear'; count: number; step: Vec3 }
  /** About a vertical axis through `center`; `angle` is the total sweep. */
  | { kind: 'circular'; count: number; angle: number; center: [number, number] };

/** Angle between neighbours: a full turn spreads evenly, less ends on the last copy. */
export function arrayStepAngle(count: number, angle: number): number {
  const full = Math.abs(Math.abs(angle) - 360) < 1e-6;
  return full ? angle / count : angle / Math.max(1, count - 1);
}

/** Add count − 1 copies of the objects; the originals are the first item. */
export function arrayObjs(objs: Obj[], ids: string[], spec: ArraySpec): { objs: Obj[]; ids: string[] } {
  const set = new Set(ids);
  const src = objs.filter((o) => set.has(o.id));
  const copies: Obj[] = [];
  const n = Math.max(1, Math.round(spec.count));
  for (let i = 1; i < n; i++) {
    for (const o of src) {
      const c = reId(structuredClone(o));
      if (spec.kind === 'linear') {
        copies.push({ ...c, pos: [clean(o.pos[0] + spec.step[0] * i), clean(o.pos[1] + spec.step[1] * i), clean(o.pos[2] + spec.step[2] * i)] });
      } else {
        const a = (arrayStepAngle(n, spec.angle) * i * Math.PI) / 180;
        const [cx, cy] = spec.center;
        const turn = new THREE.Matrix4().makeTranslation(cx, cy, 0)
          .multiply(new THREE.Matrix4().makeRotationZ(a))
          .multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, 0));
        copies.push(withMatrix(c, turn.multiply(objMatrix(o))));
      }
    }
  }
  return { objs: [...objs, ...copies], ids: copies.map((c) => c.id) };
}
