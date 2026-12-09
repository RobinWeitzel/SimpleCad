// Shape → triangle mesh, via the kernel. Geometry is built in the shape's
// local frame and cached by its parameters, so moving or rotating an object
// never rebuilds it.
import type { Kernel } from './kernel';
import { SHAPES, normalizeParams } from '../model/shapes';
import type { ShapeKind } from '../model/types';

export interface RawMesh {
  /** xyz per vertex */
  positions: Float32Array;
  /** 3 vertex indices per triangle */
  indices: Uint32Array;
}

export function shapeKey(kind: ShapeKind, params: Record<string, number>): string {
  const p = normalizeParams(kind, params);
  return kind + ':' + SHAPES[kind].params.map((d) => p[d.key]).join(',');
}

export function buildShapeMesh(k: Kernel, kind: ShapeKind, params: Record<string, number>): RawMesh {
  const m = SHAPES[kind].build(k, normalizeParams(kind, params));
  try {
    const mesh = m.getMesh();
    const n = mesh.numProp;
    const count = mesh.vertProperties.length / n;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = mesh.vertProperties[i * n];
      positions[i * 3 + 1] = mesh.vertProperties[i * n + 1];
      positions[i * 3 + 2] = mesh.vertProperties[i * n + 2];
    }
    return { positions, indices: new Uint32Array(mesh.triVerts) };
  } finally {
    m.delete();
  }
}

/** Axis-aligned bounds of a mesh, in its own frame. */
export function meshBounds(m: RawMesh): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = m.positions[i + a];
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  return { min, max };
}
