// Imported meshes ("assets"), stored once per document and shared by every
// object that uses them. In the document they are base64 text; here they
// are decoded once and kept by id (ids are content hashes, so they never
// change meaning).
import type { Kernel } from './kernel';
import type { Vec3 } from './vec';
import type { IndexedMesh } from '../io/stl';

type Manifold = ReturnType<Kernel['Manifold']['cube']>;

/** How an asset is stored in a document. */
export interface StoredAsset {
  name: string;
  /** Float32 xyz, little-endian, base64. */
  positions: string;
  /** Uint32 triangle indices, little-endian, base64. */
  indices: string;
}

const stored = new Map<string, StoredAsset>();
const decoded = new Map<string, IndexedMesh>();

/** Make a document's assets available for building (cheap to repeat). */
export function registerAssets(assets: Record<string, StoredAsset> | undefined): void {
  if (!assets) return;
  for (const [id, a] of Object.entries(assets)) if (!stored.has(id)) stored.set(id, a);
}

/** The decoded mesh of an asset, or null if unknown. */
export function getAsset(id: string): IndexedMesh | null {
  let m = decoded.get(id);
  if (m) return m;
  const s = stored.get(id);
  if (!s) return null;
  m = decodeAsset(s);
  decoded.set(id, m);
  return m;
}

export function decodeAsset(s: StoredAsset): IndexedMesh {
  const positions = new Float32Array(fromBase64(s.positions).buffer);
  const indices = new Uint32Array(fromBase64(s.indices).buffer);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const a = i % 3;
    if (positions[i] < min[a]) min[a] = positions[i];
    if (positions[i] > max[a]) max[a] = positions[i];
  }
  const size: Vec3 = positions.length ? [max[0] - min[0], max[1] - min[1], max[2] - min[2]] : [0, 0, 0];
  return { positions, indices, size };
}

/** A stored asset and its id (a hash of its content). */
export function encodeAsset(name: string, mesh: IndexedMesh): { id: string; asset: StoredAsset } {
  const asset: StoredAsset = {
    name,
    positions: toBase64(new Uint8Array(mesh.positions.buffer, mesh.positions.byteOffset, mesh.positions.byteLength)),
    indices: toBase64(new Uint8Array(mesh.indices.buffer, mesh.indices.byteOffset, mesh.indices.byteLength)),
  };
  return { id: `m${hash(asset.positions + asset.indices)}`, asset };
}

/** Is a stored asset well-formed (whole triangles, indices in range)? */
export function validAsset(s: StoredAsset): boolean {
  try {
    const m = decodeAsset(s);
    const n = m.positions.length / 3;
    return m.indices.length > 0 && m.indices.length % 3 === 0 && m.positions.length % 3 === 0 && m.indices.every((i) => i < n);
  } catch {
    return false;
  }
}

/**
 * A manifold of a mesh, or null if it isn't a closed, watertight solid.
 * Inside-out meshes are turned the right way. Caller owns the result.
 */
export function meshManifold(k: Kernel, mesh: IndexedMesh): Manifold | null {
  const make = (tri: Uint32Array) => {
    try {
      const m = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: tri }));
      if (m.status() !== 'NoError' || m.isEmpty()) {
        m.delete();
        return null;
      }
      return m;
    } catch {
      return null;
    }
  };
  const m = make(mesh.indices);
  if (!m || m.volume() >= 0) return m;
  m.delete();
  const flipped = new Uint32Array(mesh.indices.length);
  for (let i = 0; i < flipped.length; i += 3) {
    flipped[i] = mesh.indices[i];
    flipped[i + 1] = mesh.indices[i + 2];
    flipped[i + 2] = mesh.indices[i + 1];
  }
  return make(flipped);
}

/** Build an object's imported mesh at a size, mirrored across x if asked. Null if unknown or broken. */
export function buildAsset(k: Kernel, id: string, size: Vec3, flip = false): Manifold | null {
  const mesh = getAsset(id);
  if (!mesh) return null;
  const base = meshManifold(k, mesh);
  if (!base) return null;
  const s = mesh.size.map((v, i) => (v > 1e-9 ? size[i] / v : 1)) as Vec3;
  if (flip) s[0] = -s[0];
  const out = base.scale(s);
  base.delete();
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  // A fresh, aligned buffer so typed views of it work.
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** FNV-1a, 32 bits, as hex. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
