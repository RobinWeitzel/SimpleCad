// Pure document operations. Documents are never mutated: every op returns a
// new document that shares unchanged objects with the old one.
import type { Vec3 } from '../geom/vec';
import type { Doc, Obj, ShapeKind, ShapeObj } from './types';
import { defaultParams } from './shapes';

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
  return { id: newId(), kind, params: defaultParams(kind), pos, rot: [0, 0, 0], mode: 'solid', color };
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

/** Copies of objects with fresh ids, shifted by `offset`. */
export function duplicate(doc: Doc, ids: Iterable<string>, offset: Vec3): { doc: Doc; ids: string[] } {
  const set = new Set(ids);
  const copies = doc.objects
    .filter((o) => set.has(o.id))
    .map((o) => reId({ ...structuredClone(o), pos: [o.pos[0] + offset[0], o.pos[1] + offset[1], o.pos[2] + offset[2]] }));
  return { doc: addObjects(doc, copies), ids: copies.map((c) => c.id) };
}

function reId(o: Obj): Obj {
  return o.kind === 'group' ? { ...o, id: newId(), children: o.children.map(reId) } : { ...o, id: newId() };
}
