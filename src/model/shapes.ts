// The shape catalog: everything the app knows about each kind of shape.
// Every shape is built with its base centred on the local origin (z = 0 up),
// so a new object stands on whatever it is placed on — except shapes that
// `hang` below it (a screw hole sinks into the face it is placed on). Every
// shape is symmetric across its own x = 0 plane (mirroring relies on that).
import type { Kernel } from '../geom/kernel';
import { buildAsset } from '../geom/assets';
import type { Shell, ShapeKind } from './types';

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
  /**
   * Parameters that scale along with an axis parameter when a handle
   * resizes the shape (e.g. a cone's top with its bottom diameter).
   */
  linked?: Record<string, string[]>;
  /** Size along local x, y, z (default: the axis parameters). */
  size?(p: Record<string, number>): Vec3;
  /**
   * The shape hangs down from its origin instead of standing on it: it
   * spans z from −height up to `size.z − height` (a small lip above the
   * face, so the cut is clean). Its height handle is at the bottom.
   */
  hangs?(p: Record<string, number>): number;
  /** New objects of this kind start as holes. */
  hole?: boolean;
  /**
   * Hollowing out: the cavity is this shape again with the parameters
   * `inner` gives (null if the wall leaves no room), raised by the wall.
   * `open`: whether the cavity may break through the top.
   */
  shell?: { open: boolean; inner(p: Record<string, number>, wall: number, open: boolean): Record<string, number> | null };
  /** Text of the dimension label for a parameter (default: the number, "Ø" for diameters). */
  dimText?(key: string, v: number): string;
  /** Build the solid in local coordinates. Caller owns (deletes) the result. */
  build(k: Kernel, p: Record<string, number>): Manifold;
}

/** How far a hanging shape reaches above its origin, so it cuts through the face cleanly. */
export const LIP = 0.2;

/**
 * Metric socket-head screws: clearance hole, counterbore diameter and
 * depth (ISO 273 medium fit; DIN 974 for ISO 4762 heads). Sizes between
 * rows are interpolated.
 */
const SCREWS: [m: number, clearance: number, bore: number, depth: number][] = [
  [2, 2.4, 4.4, 2.4],
  [2.5, 2.9, 5.5, 2.9],
  [3, 3.4, 6.5, 3.4],
  [4, 4.5, 8, 4.4],
  [5, 5.5, 10, 5.4],
  [6, 6.6, 11, 6.5],
  [8, 9, 15, 8.6],
  [10, 11, 18, 10.8],
  [12, 13.5, 20, 13],
];

/** Clearance diameter, counterbore diameter and depth for an M size. */
export function screwSize(m: number): { clearance: number; bore: number; depth: number } {
  const i = Math.max(
    1,
    SCREWS.findIndex((r) => r[0] >= m),
  );
  const [m0, c0, b0, d0] = SCREWS[Math.min(i, SCREWS.length - 1) - 1];
  const [m1, c1, b1, d1] = SCREWS[Math.min(i, SCREWS.length - 1)];
  const f = Math.min(1, Math.max(0, (m - m0) / (m1 - m0)));
  return { clearance: c0 + (c1 - c0) * f, bore: b0 + (b1 - b0) * f, depth: d0 + (d1 - d0) * f };
}

/**
 * Height of a cavity in a shape of height h standing on its base: up to a
 * wall below the top, or through it when open. Null if there's no room.
 */
function cavity(h: number, wall: number, open: boolean): number | null {
  const ch = open ? h - wall + 1 : h - 2 * wall;
  return ch > 0.01 ? ch : null;
}

/** Inner sizes that must stay positive; null if any doesn't. */
function room(p: Record<string, number>, ...keys: string[]): Record<string, number> | null {
  return keys.every((k) => p[k] > 0.01) ? p : null;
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
    shell: {
      open: true,
      inner: (p, t, open) => {
        const h = cavity(p.h, t, open);
        return h === null ? null : room({ w: p.w - 2 * t, d: p.d - 2 * t, h, r: Math.max(0, p.r - t) }, 'w', 'd');
      },
    },
    build: (k, p) => {
      const r = Math.min(p.r, Math.min(p.w, p.d) / 2 - 0.01);
      if (r <= 0.01) return k.Manifold.cube([p.w, p.d, p.h], false).translate([-p.w / 2, -p.d / 2, 0]);
      const x = p.w / 2 - r,
        y = p.d / 2 - r;
      const corners = [
        [x, y],
        [-x, y],
        [-x, -y],
        [x, -y],
      ].map(([cx, cy]) => k.CrossSection.circle(r, CIRCLE_SEGMENTS).translate([cx, cy]));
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
    shell: {
      open: true,
      inner: (p, t, open) => {
        const h = cavity(p.h, t, open);
        return h === null ? null : room({ dia: p.dia - 2 * t, h }, 'dia');
      },
    },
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
    // Approximate: the same taper, both diameters less two walls.
    shell: {
      open: true,
      inner: (p, t, open) => {
        const h = cavity(p.h, t, open);
        return h === null ? null : room({ dia: p.dia - 2 * t, top: Math.max(0, p.top - 2 * t), h }, 'dia');
      },
    },
    linked: { dia: ['top'] },
    size: (p) => [Math.max(p.dia, p.top), Math.max(p.dia, p.top), p.h],
    build: (k, p) => k.Manifold.cylinder(p.h, p.dia / 2, p.top / 2, CIRCLE_SEGMENTS, false),
  },
  sphere: {
    kind: 'sphere',
    label: 'Sphere',
    params: [size('dia', 'Diameter', 20)],
    axes: { x: 'dia', y: 'dia', z: 'dia' },
    shell: { open: false, inner: (p, t) => room({ dia: p.dia - 2 * t }, 'dia') },
    build: (k, p) => k.Manifold.sphere(p.dia / 2, CIRCLE_SEGMENTS).translate([0, 0, p.dia / 2]),
  },
  wedge: {
    kind: 'wedge',
    label: 'Wedge',
    params: [size('w', 'Width', 20), size('d', 'Depth', 20), size('h', 'Height', 20)],
    axes: { x: 'w', y: 'd', z: 'h' },
    // A ramp: full height at the back (+y), down to nothing at the front.
    build: (k, p) => {
      const tri = new k.CrossSection([
        [
          [-p.d / 2, 0],
          [p.d / 2, 0],
          [p.d / 2, p.h],
        ],
      ]);
      const prism = tri.extrude(p.w);
      tri.delete();
      // (a, b, c) → (c − w/2, a, b): profile in the YZ plane, extruded along X.
      const m = prism.transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, -p.w / 2, 0, 0, 1]);
      prism.delete();
      return m;
    },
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
    shell: {
      open: true,
      inner: (p, t, open) => {
        const h = cavity(p.h, t, open);
        return h === null ? null : room({ n: p.n, s: p.s - 2 * t, h }, 's');
      },
    },
    size: (p) => {
      const pts = polygon(p.n, p.s);
      const xs = pts.map((q) => q[0]),
        ys = pts.map((q) => q[1]);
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
    // A hollow ring: same centre line, a thinner tube.
    shell: { open: false, inner: (p, w) => room({ dia: p.dia - 2 * w, t: torusThickness(p) - 2 * w }, 't') },
    size: (p) => [p.dia, p.dia, torusThickness(p)],
    build: (k, p) => {
      const t = torusThickness(p);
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
    params: [size('l', 'Length', 30), size('w', 'Width', 10), size('h', 'Height', 10)],
    axes: { x: 'l', y: 'w', z: 'h' },
    shell: {
      open: true,
      inner: (p, t, open) => {
        const h = cavity(p.h, t, open);
        return h === null ? null : room({ l: p.l - 2 * t, w: p.w - 2 * t, h }, 'l', 'w');
      },
    },
    size: (p) => [Math.max(p.l, p.w), p.w, p.h],
    // A rounded-end slot (stadium), e.g. for adjustment holes.
    build: (k, p) => {
      const r = p.w / 2;
      const x = Math.max(0, p.l / 2 - r);
      const ends = [-x, x].map((cx) => k.CrossSection.circle(r, CIRCLE_SEGMENTS).translate([cx, 0]));
      const outline = k.CrossSection.hull(ends);
      const m = outline.extrude(p.h);
      for (const c of [...ends, outline]) c.delete();
      return m;
    },
  },
  lprofile: {
    kind: 'lprofile',
    label: 'L profile',
    params: [size('l', 'Length', 40), size('w', 'Width', 20), size('h', 'Height', 20), size('t', 'Thickness', 3)],
    axes: { x: 'l', y: 'w', z: 'h' },
    // Angle: a leg along the floor and one up the back (−y), along X.
    build: (k, p) => {
      const t = wall(p.t, p.w, p.h);
      const y0 = -p.w / 2,
        y1 = p.w / 2;
      return extrudeYZ(
        k,
        [
          [y0, 0],
          [y1, 0],
          [y1, t],
          [y0 + t, t],
          [y0 + t, p.h],
          [y0, p.h],
        ],
        p.l,
      );
    },
  },
  uprofile: {
    kind: 'uprofile',
    label: 'U profile',
    params: [size('l', 'Length', 40), size('w', 'Width', 20), size('h', 'Height', 15), size('t', 'Thickness', 2)],
    axes: { x: 'l', y: 'w', z: 'h' },
    // Channel: a base and two side walls, open at the top.
    build: (k, p) => {
      const t = wall(p.t, p.w / 2, p.h);
      const y0 = -p.w / 2,
        y1 = p.w / 2;
      return extrudeYZ(
        k,
        [
          [y0, 0],
          [y1, 0],
          [y1, p.h],
          [y1 - t, p.h],
          [y1 - t, t],
          [y0 + t, t],
          [y0 + t, p.h],
          [y0, p.h],
        ],
        p.l,
      );
    },
  },
  tprofile: {
    kind: 'tprofile',
    label: 'T profile',
    params: [size('l', 'Length', 40), size('w', 'Width', 20), size('h', 'Height', 20), size('t', 'Thickness', 3)],
    axes: { x: 'l', y: 'w', z: 'h' },
    // A stem standing on the floor with a flange across the top.
    build: (k, p) => {
      const t = wall(p.t, p.w, p.h);
      const s = t / 2,
        f = p.w / 2,
        top = p.h - t;
      return extrudeYZ(
        k,
        [
          [-s, 0],
          [s, 0],
          [s, top],
          [f, top],
          [f, p.h],
          [-f, p.h],
          [-f, top],
          [-s, top],
        ],
        p.l,
      );
    },
  },
  screw: {
    kind: 'screw',
    label: 'Screw hole',
    params: [{ key: 'm', label: 'Size (M)', default: 3, min: 2, max: 12, unit: '' }, size('h', 'Length', 16, 1)],
    axes: { x: 'm', y: 'm', z: 'h' },
    hole: true,
    hangs: (p) => p.h,
    dimText: (key, v) => (key === 'm' ? `M${v}` : String(v)),
    size: (p) => {
      const s = screwSize(p.m);
      return [s.bore, s.bore, p.h + LIP];
    },
    // Clearance hole with a counterbore for a socket head, hanging down
    // from the face it is placed on.
    build: (k, p) => {
      const s = screwSize(p.m);
      const depth = Math.min(s.depth, p.h);
      const shaft = k.Manifold.cylinder(p.h + LIP, s.clearance / 2, s.clearance / 2, CIRCLE_SEGMENTS, false).translate([0, 0, -p.h]);
      const bore = k.Manifold.cylinder(depth + LIP, s.bore / 2, s.bore / 2, CIRCLE_SEGMENTS, false).translate([0, 0, -depth]);
      const m = shaft.add(bore);
      shaft.delete();
      bore.delete();
      return m;
    },
  },
  mesh: {
    kind: 'mesh',
    label: 'Imported',
    params: [size('w', 'Width', 20), size('d', 'Depth', 20), size('h', 'Height', 20)],
    axes: { x: 'w', y: 'd', z: 'h' },
    // The geometry comes from the object's asset (see buildShape); this
    // stand-in only shows if the asset is missing.
    build: (k, p) => k.Manifold.cube([p.w, p.d, p.h], false).translate([-p.w / 2, -p.d / 2, 0]),
  },
};

/** A ring's tube can be at most half its outer diameter (no hole left). */
function torusThickness(p: Record<string, number>): number {
  return Math.min(p.t, p.dia / 2 - 0.01);
}

/**
 * Extrude a profile drawn in the YZ plane (as [y, z] points, counter-
 * clockwise) along X, centred on x = 0.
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

/** A profile's wall: at most what still leaves the shape whole. */
const wall = (t: number, ...limits: number[]) => Math.min(t, ...limits.map((l) => l - 0.01));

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
export const SHAPE_KINDS: ShapeKind[] = [
  'box',
  'cylinder',
  'sphere',
  'tube',
  'cone',
  'wedge',
  'prism',
  'torus',
  'slot',
  'lprofile',
  'uprofile',
  'tprofile',
  'screw',
];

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

/** Lowest local z of a shape: 0, or below 0 for shapes that hang. */
export function shapeBottom(kind: ShapeKind, params: Record<string, number>): number {
  const def = SHAPES[kind];
  return def.hangs ? -def.hangs(normalizeParams(kind, params)) : 0;
}

/**
 * Build a shape, hollowed out if it has a shell its kind supports.
 * Caller owns (deletes) the result.
 */
export function buildShape(
  k: Kernel,
  kind: ShapeKind,
  params: Record<string, number>,
  shell?: Shell,
  mesh?: { asset?: string; flip?: boolean },
): Manifold {
  const def = SHAPES[kind];
  const p = normalizeParams(kind, params);
  if (kind === 'mesh') {
    const m = mesh?.asset ? buildAsset(k, mesh.asset, [p.w, p.d, p.h], mesh.flip) : null;
    if (m) return m;
    throw new Error(`imported mesh ${mesh?.asset ?? '(none)'} is missing or not a closed solid`);
  }
  const solid = def.build(k, p);
  const inner = shell && shell.wall > 0 && def.shell ? def.shell.inner(p, shell.wall, shell.open && def.shell.open) : null;
  if (!inner) return solid;
  const raw = def.build(k, normalizeParams(kind, { ...p, ...inner }));
  const hollow = raw.translate([0, 0, shell!.wall]);
  raw.delete();
  const out = solid.subtract(hollow);
  solid.delete();
  hollow.delete();
  return out;
}

/** Key of a shell for caches ('' when solid or not supported). */
export function shellKey(kind: ShapeKind, shell?: Shell): string {
  return shell && shell.wall > 0 && SHAPES[kind].shell ? `s${shell.wall}${shell.open && SHAPES[kind].shell!.open ? 'o' : 'c'}` : '';
}
