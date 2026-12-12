// STL import: binary or ASCII → a welded, indexed triangle mesh standing
// on z = 0, centred on x = y = 0.
import type { Vec3 } from '../geom/vec';

export interface IndexedMesh {
  /** xyz per vertex */
  positions: Float32Array;
  /** 3 vertex indices per triangle */
  indices: Uint32Array;
  /** Bounding-box size. */
  size: Vec3;
}

/**
 * Triangle soup (9 floats per triangle) from an STL file; throws if it isn't one.
 * Binary files may carry padding after the triangles, and their header may
 * start with "solid" like an ASCII file (some CAD tools write that).
 */
export function parseSTL(buf: ArrayBuffer): Float32Array {
  const dv = new DataView(buf);
  if (buf.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    const fits = n > 0 && 84 + n * 50 <= buf.byteLength;
    if (fits && (84 + n * 50 === buf.byteLength || !looksAscii(buf))) {
      const out = new Float32Array(n * 9);
      for (let t = 0; t < n; t++) {
        const o = 84 + t * 50 + 12; // skip the normal
        for (let i = 0; i < 9; i++) out[t * 9 + i] = dv.getFloat32(o + i * 4, true);
      }
      return out;
    }
  }
  const text = new TextDecoder().decode(buf);
  if (!/^\s*solid/i.test(text)) throw new Error('not an STL file');
  const nums: number[] = [];
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) nums.push(Number(m[1]), Number(m[2]), Number(m[3]));
  if (!nums.length || nums.length % 9 || nums.some((v) => !Number.isFinite(v))) throw new Error('not an STL file');
  return new Float32Array(nums);
}

/** Does the start of a file read like an ASCII STL (a "facet" soon after "solid")? */
function looksAscii(buf: ArrayBuffer): boolean {
  const head = new TextDecoder().decode(buf.slice(0, 1024));
  return /^\s*solid[^\n]*\n\s*(facet|endsolid)/i.test(head);
}

/**
 * Merge vertices that share a position (STL repeats them per triangle),
 * drop degenerate triangles, and move the mesh to stand on z = 0 centred
 * on x = y = 0.
 */
export function weld(soup: Float32Array): IndexedMesh {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < soup.length; i++) {
    const a = i % 3;
    if (soup[i] < min[a]) min[a] = soup[i];
    if (soup[i] > max[a]) max[a] = soup[i];
  }
  const shift = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]];
  const map = new Map<string, number>();
  const pos: number[] = [];
  const idx: number[] = [];
  const vert = (i: number) => {
    const x = soup[i] + shift[0],
      y = soup[i + 1] + shift[1],
      z = soup[i + 2] + shift[2];
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let v = map.get(key);
    if (v === undefined) {
      v = pos.length / 3;
      map.set(key, v);
      pos.push(x, y, z);
    }
    return v;
  };
  for (let t = 0; t < soup.length; t += 9) {
    const a = vert(t),
      b = vert(t + 3),
      c = vert(t + 6);
    if (a !== b && b !== c && a !== c) idx.push(a, b, c);
  }
  return {
    positions: new Float32Array(pos),
    indices: new Uint32Array(idx),
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
  };
}
