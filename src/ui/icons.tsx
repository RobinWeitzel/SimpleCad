import type { ComponentChildren } from 'preact';
import { Shapes, Box, Circle, CircleDot, Cone, Cylinder, Donut, Group, Hexagon, TriangleRight } from 'lucide-preact';
import { SHAPES } from '../model/shapes';
import type { Obj, ShapeKind } from '../model/types';

/** An icon component: Lucide's, or one of ours drawn in the same style. */
export type Icon = (props: { size?: number }) => ComponentChildren;

/** A 24×24 outline icon in Lucide's style. */
function outline(d: string, dashed = false): Icon {
  return ({ size = 24 }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linejoin="round"
      stroke-dasharray={dashed ? '3 2.2' : undefined}
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export const SHAPE_ICONS: Record<ShapeKind, Icon> = {
  box: Box,
  cylinder: Cylinder,
  sphere: Circle,
  tube: CircleDot,
  cone: Cone,
  wedge: TriangleRight,
  prism: Hexagon,
  torus: Donut,
  slot: outline('M8 8h8a4 4 0 0 1 0 8H8a4 4 0 0 1 0-8z'),
  lprofile: outline('M5 4v16h14v-4H9V4z'),
  uprofile: outline('M4 5v14h16V5h-4v10H8V5z'),
  tprofile: outline('M3 4h18v4h-7v12h-4V8H3z'),
  screw: outline('M6 3h12v5h-4v13h-4V8H6z', true),
  mesh: Shapes,
};

export function objIcon(o: Obj): Icon {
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
