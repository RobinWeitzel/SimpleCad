// Solid evaluation: shapes, groups and holes → coloured triangle meshes.
//
// Rules:
//  - A group is the union of its solid children minus the union of its hole
//    children, in the group's own frame. A group with only holes is the
//    union of its holes (so it can be used as one big hole).
//  - At any level, a hole cuts the solid siblings it overlaps.
//
// Faces keep the colour of the part they came from; faces made by a cut
// take the colour of the object being cut. Results are cached by content.
import * as THREE from 'three';
import type { Kernel } from './kernel';
import { SHAPES, buildShape, normalizeParams, shellKey } from '../model/shapes';
import type { Obj } from '../model/types';
import { objMatrix, worldBox } from './transform';

type Manifold = ReturnType<Kernel['Manifold']['cube']>;
type Mat4 = Parameters<Manifold['transform']>[0];

export interface ColoredMesh {
  /** xyz per vertex */
  positions: Float32Array;
  /** 3 vertex indices per triangle */
  indices: Uint32Array;
  /** Per triangle: index into `colors`. */
  triColor: Uint16Array;
  colors: string[];
}

const mat = (m: THREE.Matrix4) => m.elements as unknown as Mat4;

/** Geometry-relevant content of an object (no id, name, visibility). */
export function geometryKey(o: Obj): string {
  const t = `${o.pos.join(',')}|${o.rot.join(',')}|${o.mode}`;
  if (o.kind === 'group') return `g(${t}|${o.children.map(geometryKey).join(';')})`;
  const p = normalizeParams(o.kind, o.params);
  const shell = (o.mode === 'solid' ? shellKey(o.kind, o.shell) : '') + (o.kind === 'mesh' ? `@${o.asset}${o.flip ? 'f' : ''}` : '');
  return `${o.kind}(${t}|${o.color}|${SHAPES[o.kind].params.map((d) => p[d.key]).join(',')}${shell})`;
}

/**
 * Build an object as a manifold in its own frame. When `paint` is set, each
 * leaf shape's run id is recorded with its colour.
 */
function build(k: Kernel, o: Obj, colors: Map<number, string>, paint: boolean): Manifold {
  if (o.kind !== 'group') {
    const raw = buildShape(k, o.kind, o.params, o.mode === 'solid' ? o.shell : undefined, o);
    const m = raw.asOriginal();
    raw.delete();
    if (paint) colors.set(m.originalID(), o.color);
    return m;
  }
  const place = (c: Obj, paintIt: boolean) => {
    const local = build(k, c, colors, paintIt);
    const m = local.transform(mat(objMatrix(c)));
    local.delete();
    return m;
  };
  const solids = o.children.filter((c) => c.mode === 'solid');
  const holes = o.children.filter((c) => c.mode === 'hole');
  if (!solids.length)
    return unionAll(
      k,
      holes.map((c) => place(c, paint)),
    );
  const body = unionAll(
    k,
    solids.map((c) => place(c, paint)),
  );
  if (!holes.length) return body;
  const cut = unionAll(
    k,
    holes.map((c) => place(c, false)),
  );
  const out = body.subtract(cut);
  body.delete();
  cut.delete();
  return out;
}

function unionAll(k: Kernel, parts: Manifold[]): Manifold {
  if (parts.length === 1) return parts[0];
  const out = k.Manifold.union(parts);
  for (const p of parts) p.delete();
  return out;
}

/** The first solid leaf's colour: used for faces a cut creates. */
export function baseColor(o: Obj): string {
  if (o.kind !== 'group') return o.color;
  const s = o.children.find((c) => c.mode === 'solid') ?? o.children[0];
  return s ? baseColor(s) : o.color;
}

function toMesh(m: Manifold, colors: Map<number, string>, fallback: string): ColoredMesh {
  const mesh = m.getMesh();
  const n = mesh.numProp;
  const count = mesh.vertProperties.length / n;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = mesh.vertProperties[i * n];
    positions[i * 3 + 1] = mesh.vertProperties[i * n + 1];
    positions[i * 3 + 2] = mesh.vertProperties[i * n + 2];
  }
  const indices = new Uint32Array(mesh.triVerts);
  const triColor = new Uint16Array(indices.length / 3);
  const palette: string[] = [fallback];
  const runIndex = mesh.runIndex;
  const runIds = mesh.runOriginalID;
  if (runIndex && runIds) {
    for (let r = 0; r < runIds.length; r++) {
      const c = colors.get(runIds[r]) ?? fallback;
      let ci = palette.indexOf(c);
      if (ci < 0) ci = palette.push(c) - 1;
      triColor.fill(ci, runIndex[r] / 3, runIndex[r + 1] / 3);
    }
  }
  return { positions, indices, triColor, colors: palette };
}

/** An object in its own frame, cut by sibling holes (same parent frame). */
function buildCut(k: Kernel, o: Obj, cutters: Obj[], colors: Map<number, string>): Manifold {
  const m = build(k, o, colors, o.mode === 'solid');
  if (!cutters.length) return m;
  const inv = objMatrix(o).invert();
  const cut = unionAll(
    k,
    cutters.map((h) => {
      const local = build(k, h, colors, false);
      const placed = local.transform(mat(inv.clone().multiply(objMatrix(h))));
      local.delete();
      return placed;
    }),
  );
  const out = m.subtract(cut);
  m.delete();
  cut.delete();
  return out;
}

/**
 * Mesh of an object in its own frame, cut by the given sibling holes
 * (in the same parent frame as `o`).
 */
export function evaluate(k: Kernel, o: Obj, cutters: Obj[] = []): ColoredMesh {
  const colors = new Map<number, string>();
  const m = buildCut(k, o, cutters, colors);
  try {
    return toMesh(m, colors, baseColor(o));
  } finally {
    m.delete();
  }
}

/** Holes whose bounds overlap an object's bounds. */
export function overlappingHoles(o: Obj, holes: Obj[]): Obj[] {
  if (!holes.length) return [];
  const b = worldBox(o);
  return holes.filter((h) => h !== o && worldBox(h).intersectsBox(b));
}

/** Plain mesh: positions and triangle indices. */
export interface Mesh {
  positions: Float32Array;
  indices: Uint32Array;
}

/**
 * Solid objects of a level as meshes in the parent frame, with the level's
 * holes applied. `only` limits which objects are included (holes still cut).
 * With `merge`, everything is joined into one mesh.
 */
export function levelMeshes(k: Kernel, objs: Obj[], only?: Iterable<string>, merge = false): { obj: Obj; mesh: Mesh }[] {
  const pick = only ? new Set(only) : null;
  const holes = objs.filter((o) => o.mode === 'hole' && !o.hidden);
  const solids = objs.filter((o) => o.mode === 'solid' && !o.hidden && (!pick || pick.has(o.id)));
  const placed = solids.map((o) => {
    const local = buildCut(k, o, overlappingHoles(o, holes), new Map());
    const m = local.transform(mat(objMatrix(o)));
    local.delete();
    return { obj: o, m };
  });
  const parts =
    merge && placed.length > 1
      ? [
          {
            obj: placed[0].obj,
            m: unionAll(
              k,
              placed.map((p) => p.m),
            ),
          },
        ]
      : placed;
  return parts
    .map(({ obj, m }) => {
      const mesh = toMesh(m, new Map(), '');
      m.delete();
      return { obj, mesh: { positions: mesh.positions, indices: mesh.indices } };
    })
    .filter((p) => p.mesh.indices.length > 0);
}

/** Volume of an evaluated object (for tests and future readouts). */
export function volumeOf(k: Kernel, o: Obj, cutters: Obj[] = []): number {
  const colors = new Map<number, string>();
  const m = build(k, o, colors, false);
  if (!cutters.length) {
    const v = m.volume();
    m.delete();
    return v;
  }
  const inv = objMatrix(o).invert();
  const parts = cutters.map((h) => {
    const l = build(k, h, colors, false);
    const p = l.transform(mat(inv.clone().multiply(objMatrix(h))));
    l.delete();
    return p;
  });
  const cut = unionAll(k, parts);
  const out = m.subtract(cut);
  const v = out.volume();
  for (const x of [m, cut, out]) x.delete();
  return v;
}

/** Small LRU cache of evaluated meshes keyed by content. */
export class MeshCache {
  private map = new Map<string, ColoredMesh>();
  private total = 0;

  /** At most `limit` meshes and `maxBytes` of mesh data (least recently used go first). */
  constructor(
    private limit = 300,
    private maxBytes = 64 * 1024 * 1024,
  ) {}

  /** Cache key of an object as cut by the given sibling holes. */
  key(o: Obj, cutters: Obj[]): string {
    return (
      geometryKey({ ...o, pos: [0, 0, 0], rot: [0, 0, 0] }) + (cutters.length ? `-${cutters.map((h) => cutterKey(o, h)).join(';')}` : '')
    );
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  /** Bytes of mesh data held. */
  get bytes(): number {
    return this.total;
  }

  get size(): number {
    return this.map.size;
  }

  get(k: Kernel, o: Obj, cutters: Obj[]): { key: string; mesh: ColoredMesh } {
    const key = this.key(o, cutters);
    let mesh = this.map.get(key);
    if (mesh) {
      this.map.delete(key);
    } else {
      mesh = evaluate(k, { ...o }, cutters);
      this.total += meshBytes(mesh);
    }
    this.map.set(key, mesh);
    // Evict the oldest, but never the mesh just asked for.
    while (this.map.size > 1 && (this.map.size > this.limit || this.total > this.maxBytes)) {
      const oldest = this.map.keys().next().value!;
      this.total -= meshBytes(this.map.get(oldest)!);
      this.map.delete(oldest);
    }
    return { key, mesh };
  }
}

function meshBytes(m: ColoredMesh): number {
  return m.positions.byteLength + m.indices.byteLength + m.triColor.byteLength;
}

/**
 * Cache key of a cutter: its content plus its placement relative to the
 * object it cuts. The rotation is the full quaternion with w ≥ 0 (q and −q
 * are the same turn); x, y, z alone can't tell +θ from −θ.
 */
export function cutterKey(o: Obj, h: Obj): string {
  const m = objMatrix(o).invert().multiply(objMatrix(h));
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  m.decompose(p, q, new THREE.Vector3());
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const r = (v: number) => {
    const x = Math.round(v * 1e4) / 1e4;
    return Object.is(x, -0) ? 0 : x;
  };
  const shape = geometryKey({ ...h, pos: [0, 0, 0], rot: [0, 0, 0] });
  return `${shape}@${[p.x, p.y, p.z].map(r).join(',')}|${[q.x, q.y, q.z, q.w].map(r).join(',')}`;
}
