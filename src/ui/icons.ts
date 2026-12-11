import { Box, Circle, CircleDot, Cone, Cylinder, Donut, Group, Hexagon, TriangleRight } from 'lucide-preact';
import { SHAPES } from '../model/shapes';
import type { Obj, ShapeKind } from '../model/types';

export const SHAPE_ICONS: Record<ShapeKind, typeof Box> = {
  box: Box,
  cylinder: Cylinder,
  sphere: Circle,
  tube: CircleDot,
  cone: Cone,
  wedge: TriangleRight,
  prism: Hexagon,
  torus: Donut,
};

export function objIcon(o: Obj): typeof Box {
  return o.kind === 'group' ? Group : SHAPE_ICONS[o.kind];
}

/** Display names for a level's objects: their own name, or "Box 2" by kind and order. */
export function objNames(objs: Obj[]): string[] {
  const count = new Map<string, number>();
  return objs.map((o) => {
    const n = (count.get(o.kind) ?? 0) + 1;
    count.set(o.kind, n);
    if (o.name) return o.name;
    return `${o.kind === 'group' ? 'Group' : SHAPES[o.kind].label} ${n}`;
  });
}
