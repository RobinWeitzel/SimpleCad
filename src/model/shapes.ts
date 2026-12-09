// The shape catalog: everything the app knows about each kind of shape.
// Every shape is built with its base centred on the local origin (z = 0 up),
// so a new object stands on whatever it is placed on, and every shape is
// symmetric across its own x = 0 plane (mirroring relies on that).
import type { Kernel } from '../geom/kernel';
import type { ShapeKind } from './types';

export interface ParamDef {
  key: string;
  label: string;
  default: number;
  min: number;
  max: number;
  /** Shown after the value; default "mm". */
  unit?: string;
  /** Whole numbers only. */
  integer?: boolean;
}

type Manifold = ReturnType<Kernel['Manifold']['cube']>;
type Vec3 = [number, number, number];

export interface ShapeDef {
  kind: ShapeKind;
  label: string;
  params: ParamDef[];
  /**
   * Which parameter a handle along each local axis changes. When the
   * shape's extent along that axis isn't exactly the parameter, the
   * parameter is scaled in proportion.
   */
  axes: { x: string; y: string; z: string };
  /** New objects of this kind start as holes. */
  defaultMode?: 'hole';
  /**
   * Placed into the face it is dropped on (top flush with the surface plus
   * a little overshoot) instead of standing on it.
   */
  sink?: boolean;
  /** Size along local x, y, z (default: the axis parameters). */
  size?(p: Record<string, number>): Vec3;
  /** Build the solid in local coordinates. Caller owns (deletes) the result. */
  build(k: Kernel, p: Record<string, number>): Manifold;
}

/** Facets on a full circle; enough to look smooth at mockup scale. */
export const CIRCLE_SEGMENTS = 64;

const size = (key: string, label: string, def: number, min = 0.1): ParamDef => ({ key, label, default: def, min, max: 10000 });

/** Circumradius of a regular n-gon with the given across-flats width. */
const circumradius = (n: number, flats: number) => flats / (2 * Math.cos(Math.PI / n));

export const SHAPES: Record<ShapeKind, ShapeDef> = {
  box: {
    kind: 'box',
    label: 'Box',
    params: [size('w', 'Width', 20), size('d', 'Depth', 20), size('h', 'Height', 20), size('r', 'Corner radius', 0, 0)],
    axes: { x: 'w', y: 'd', z: 'h' },
    build: (k, p) => {
      const r = Math.min(p.r, Math.min(p.w, p.d) / 2 - 0.01);
      if (r <= 0.01) return k.Manifold.cube([p.w, p.d, p.h], false).translate([-p.w / 2, -p.d / 2, 0]);
      const x = p.w / 2 - r, y = p.d / 2 - r;
      const corners = [[x, y], [-x, y], [-x, -y], [x, -y]].map(([cx, cy]) => k.CrossSection.circle(r, CIRCLE_SEGMENTS).translate([cx, cy]));
      const outline = k.CrossSection.hull(corners);
      const m = outline.extrude(p.h);
      for (const c of [...corners, outline]) c.delete();
      return m;
    },
  },
  cylinder: {
    kind: 'cylinder',
    label: 'Cylinder',
    params: [size('dia', 'Diameter', 20), size('h', 'Height', 20)],
    axes: { x: 'dia', y: 'dia', z: 'h' },
    build: (k, p) => k.Manifold.cylinder(p.h, p.dia / 2, p.dia / 2, CIRCLE_SEGMENTS, false),
  },
  tube: {
    kind: 'tube',
    label: 'Tube',
    params: [size('dia', 'Outer diameter', 20), size('wall', 'Wall', 2), size('h', 'Height', 20)],
    axes: { x: 'dia', y: 'dia', z: 'h' },
    build: (k, p) => {
      const outer = k.Manifold.cylinder(p.h, p.dia / 2, p.dia / 2, CIRCLE_SEGMENTS, false);
      const ri = p.dia / 2 - p.wall;
      if (ri <= 0.01) return outer;
      const inner = k.Manifold.cylinder(p.h + 2, ri, ri, CIRCLE_SEGMENTS, false).translate([0, 0, -1]);
      const m = outer.subtract(inner);
      outer.delete();
      inner.delete();
      return m;
    },
  },
  cone: {
    kind: 'cone',
    label: 'Cone',
    params: [size('dia', 'Bottom diameter', 20), size('top', 'Top diameter', 0, 0), size('h', 'Height', 20)],
    axes: { x: 'dia', y: 'dia', z: 'h' },
    size: (p) => [Math.max(p.dia, p.top), Math.max(p.dia, p.top), p.h],
    build: (k, p) => k.Manifold.cylinder(p.h, p.dia / 2, p.top / 2, CIRCLE_SEGMENTS, false),
  },
  sphere: {
    kind: 'sphere',
    label: 'Sphere',
    params: [size('dia', 'Diameter', 20)],
    axes: { x: 'dia', y: 'dia', z: 'dia' },
    build: (k, p) => k.Manifold.sphere(p.dia / 2, CIRCLE_SEGMENTS).translate([0, 0, p.dia / 2]),
  },
  wedge: {
    kind: 'wedge',
    label: 'Wedge',
    params: [size('w', 'Width', 20), size('d', 'Depth', 20), size('h', 'Height', 20)],
    axes: { x: 'w', y: 'd', z: 'h' },
    // A ramp: full height at the back (+y), down to nothing at the front.
    build: (k, p) => extrudeYZ(k, [[-p.d / 2, 0], [p.d / 2, 0], [p.d / 2, p.h]], p.w),
  },
  prism: {
    kind: 'prism',
    label: 'Polygon',
    params: [
      { key: 'n', label: 'Sides', default: 6, min: 3, max: 24, unit: '', integer: true },
      size('s', 'Across flats', 20),
      size('h', 'Height', 10),
    ],
    axes: { x: 's', y: 's', z: 'h' },
    size: (p) => {
      const pts = polygon(p.n, p.s);
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), p.h];
    },
    build: (k, p) => {
      const cs = new k.CrossSection([polygon(p.n, p.s)]);
      const m = cs.extrude(p.h);
      cs.delete();
      return m;
    },
  },
  torus: {
    kind: 'torus',
    label: 'Ring',
    params: [size('dia', 'Outer diameter', 30), size('t', 'Thickness', 6)],
    axes: { x: 'dia', y: 'dia', z: 't' },
    build: (k, p) => {
      const t = Math.min(p.t, p.dia / 2 - 0.01);
      const ring = (p.dia - t) / 2;
      const c = k.CrossSection.circle(t / 2, 32).translate([ring, 0]);
      const m = c.revolve(CIRCLE_SEGMENTS).translate([0, 0, t / 2]);
      c.delete();
      return m;
    },
  },
  slot: {
    kind: 'slot',
    label: 'Slot',
    params: [size('l', 'Length', 30), size('w', 'Width', 8), size('h', 'Height', 10)],
    axes: { x: 'l', y: 'w', z: 'h' },
    build: (k, p) => {
      const r = p.w / 2;
      const x = Math.max(0, p.l / 2 - r);
      const ends = [k.CrossSection.circle(r, CIRCLE_SEGMENTS).translate([-x, 0]), k.CrossSection.circle(r, CIRCLE_SEGMENTS).translate([x, 0])];
      const outline = k.CrossSection.hull(ends);
      const m = outline.extrude(p.h);
      for (const c of [...ends, outline]) c.delete();
      return m;
    },
    size: (p) => [Math.max(p.l, p.w), p.w, p.h],
  },
  angle: {
    kind: 'angle',
    label: 'L-profile',
    params: [size('l', 'Length', 40), size('w', 'Width', 20), size('h', 'Height', 20), size('t', 'Thickness', 3)],
    axes: { x: 'l', y: 'w', z: 'h' },
    build: (k, p) => {
      const t = wall(p.t, p.w, p.h);
      const [a, b] = [-p.w / 2, p.w / 2];
      return extrudeYZ(k, [[a, 0], [b, 0], [b, t], [a + t, t], [a + t, p.h], [a, p.h]], p.l);
    },
  },
  channel: {
    kind: 'channel',
    label: 'U-profile',
    params: [size('l', 'Length', 40), size('w', 'Width', 20), size('h', 'Height', 15), size('t', 'Thickness', 2)],
    axes: { x: 'l', y: 'w', z: 'h' },
    build: (k, p) => {
      const t = wall(p.t, p.w / 2, p.h);
      const [a, b] = [-p.w / 2, p.w / 2];
      return extrudeYZ(k, [[a, 0], [b, 0], [b, p.h], [b - t, p.h], [b - t, t], [a + t, t], [a + t, p.h], [a, p.h]], p.l);
    },
  },
  tee: {
    kind: 'tee',
    label: 'T-profile',
    params: [size('l', 'Length', 40), size('w', 'Width', 20), size('h', 'Height', 20), size('t', 'Thickness', 3)],
    axes: { x: 'l', y: 'w', z: 'h' },
    // Stem standing on the floor, flange on top.
    build: (k, p) => {
      const t = wall(p.t, p.w, p.h);
      const [a, b] = [-p.w / 2, p.w / 2];
      return extrudeYZ(k, [[-t / 2, 0], [t / 2, 0], [t / 2, p.h - t], [b, p.h - t], [b, p.h], [a, p.h], [a, p.h - t], [-t / 2, p.h - t]], p.l);
    },
  },
  screw: {
    kind: 'screw',
    label: 'Screw hole',
    params: [
      size('dia', 'Hole diameter', 3.4),
      size('head', 'Head diameter', 6.5, 0),
      size('headDepth', 'Head depth', 3.5, 0),
      size('h', 'Depth', 12),
    ],
    axes: { x: 'head', y: 'head', z: 'h' },
    defaultMode: 'hole',
    sink: true,
    size: (p) => [Math.max(p.dia, p.head), Math.max(p.dia, p.head), p.h],
    // Shaft from the bottom, counterbore for the head at the top.
    build: (k, p) => {
      const shaft = k.Manifold.cylinder(p.h, p.dia / 2, p.dia / 2, CIRCLE_SEGMENTS, false);
      const depth = Math.min(p.headDepth, p.h);
      if (p.head <= p.dia || depth <= 0) return shaft;
      const head = k.Manifold.cylinder(depth, p.head / 2, p.head / 2, CIRCLE_SEGMENTS, false).translate([0, 0, p.h - depth]);
      const m = shaft.add(head);
      shaft.delete();
      head.delete();
      return m;
    },
  },
};

/** How far a sunk shape sticks out of the face, so cuts never leave a skin. */
export const SINK_OVERSHOOT = 0.5;

/**
 * Extrude a profile drawn in the YZ plane (y across, z up) along X,
 * centred on x = 0, so the result is symmetric across x = 0.
 */
function extrudeYZ(k: Kernel, profile: [number, number][], length: number): Manifold {
  const cs = new k.CrossSection([profile]);
  const prism = cs.extrude(length);
  cs.delete();
  // (a, b, c) → (c − length/2, a, b)
  const m = prism.transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, -length / 2, 0, 0, 1]);
  prism.delete();
  return m;
}

/** Keep a wall thickness valid for a profile of width w and height h. */
const wall = (t: number, ...limits: number[]) => Math.max(0.1, Math.min(t, ...limits.map((l) => l - 0.1)));

/**
 * Regular polygon with a flat facing -y (so it sits flat on a face in front
 * view); symmetric across x = 0.
 */
function polygon(n: number, flats: number): [number, number][] {
  const r = circumradius(n, flats);
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + Math.PI / n + (2 * Math.PI * i) / n;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return pts;
}

/** Order of the shape library. */
export const SHAPE_KINDS: ShapeKind[] = ['box', 'cylinder', 'sphere', 'tube', 'cone', 'wedge', 'prism', 'torus'];
/** Shown under "More" in the library. */
export const MORE_KINDS: ShapeKind[] = ['slot', 'angle', 'channel', 'tee', 'screw'];

export function defaultParams(kind: ShapeKind): Record<string, number> {
  return Object.fromEntries(SHAPES[kind].params.map((d) => [d.key, d.default]));
}

/** Clamp/fill parameters so a shape can always be built. */
export function normalizeParams(kind: ShapeKind, p: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of SHAPES[kind].params) {
    let v = Number.isFinite(p[d.key]) ? p[d.key] : d.default;
    if (d.integer) v = Math.round(v);
    out[d.key] = Math.min(d.max, Math.max(d.min, v));
  }
  return out;
}

/** Extents of a shape along its local x, y, z. */
export function shapeSize(kind: ShapeKind, params: Record<string, number>): Vec3 {
  const def = SHAPES[kind];
  const p = normalizeParams(kind, params);
  return def.size ? def.size(p) : [p[def.axes.x], p[def.axes.y], p[def.axes.z]];
}
