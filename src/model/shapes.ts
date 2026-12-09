// The shape catalog: everything the app knows about each kind of shape.
// Every shape is built with its base centred on the local origin (z = 0 up),
// so a new object stands on whatever it is placed on.
import type { Kernel } from '../geom/kernel';
import type { ShapeKind } from './types';

export interface ParamDef {
  key: string;
  label: string;
  default: number;
  min: number;
  max: number;
}

export interface ShapeDef {
  kind: ShapeKind;
  label: string;
  params: ParamDef[];
  /**
   * Which parameter sets the extent along each local axis. All shapes are
   * centred in X/Y and stand on z = 0, so the extents give the local box.
   */
  axes: { x: string; y: string; z: string };
  /** Build the solid in local coordinates. Caller owns (deletes) the result. */
  build(k: Kernel, p: Record<string, number>): ReturnType<Kernel['Manifold']['cube']>;
}

/** Facets on a full circle; enough to look smooth at mockup scale. */
export const CIRCLE_SEGMENTS = 64;

const size = (key: string, label: string, def: number): ParamDef => ({ key, label, default: def, min: 0.1, max: 10000 });

export const SHAPES: Record<ShapeKind, ShapeDef> = {
  box: {
    kind: 'box',
    label: 'Box',
    params: [size('w', 'Width', 20), size('d', 'Depth', 20), size('h', 'Height', 20)],
    axes: { x: 'w', y: 'd', z: 'h' },
    build: (k, p) => k.Manifold.cube([p.w, p.d, p.h], false).translate([-p.w / 2, -p.d / 2, 0]),
  },
  cylinder: {
    kind: 'cylinder',
    label: 'Cylinder',
    params: [size('dia', 'Diameter', 20), size('h', 'Height', 20)],
    axes: { x: 'dia', y: 'dia', z: 'h' },
    build: (k, p) => k.Manifold.cylinder(p.h, p.dia / 2, p.dia / 2, CIRCLE_SEGMENTS, false),
  },
  sphere: {
    kind: 'sphere',
    label: 'Sphere',
    params: [size('dia', 'Diameter', 20)],
    axes: { x: 'dia', y: 'dia', z: 'dia' },
    build: (k, p) => k.Manifold.sphere(p.dia / 2, CIRCLE_SEGMENTS).translate([0, 0, p.dia / 2]),
  },
};

export const SHAPE_KINDS = Object.keys(SHAPES) as ShapeKind[];

export function defaultParams(kind: ShapeKind): Record<string, number> {
  return Object.fromEntries(SHAPES[kind].params.map((d) => [d.key, d.default]));
}

/** Clamp/fill parameters so a shape can always be built. */
export function normalizeParams(kind: ShapeKind, p: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of SHAPES[kind].params) {
    const v = Number.isFinite(p[d.key]) ? p[d.key] : d.default;
    out[d.key] = Math.min(d.max, Math.max(d.min, v));
  }
  return out;
}
