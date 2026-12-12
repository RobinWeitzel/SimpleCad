import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { loadKernel } from '../src/geom/kernel';
import { levelMeshes } from '../src/geom/evaluate';
import { to3MF, toSTL } from '../src/io/meshFiles';
import { makeShape } from '../src/model/doc';
import type { ShapeObj } from '../src/model/types';

const box = (x: number): ShapeObj => ({ ...makeShape('box', [x, 0, 0], '#4f86f7'), params: { w: 20, d: 20, h: 10 } });
const hole = (x: number): ShapeObj => ({ ...makeShape('cylinder', [x, 0, -1], '#000'), mode: 'hole', params: { dia: 6, h: 12 } });

/** Signed volume of a closed mesh. */
function volume(pos: Float32Array, idx: Uint32Array) {
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    v +=
      (pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) -
        pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) +
        pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])) /
      6;
  }
  return v;
}

describe('export', () => {
  it('applies holes, positions in world, skips holes themselves', async () => {
    const k = await loadKernel();
    const parts = levelMeshes(k, [box(0), box(50), hole(0)]);
    expect(parts).toHaveLength(2);
    expect(volume(parts[0].mesh.positions, parts[0].mesh.indices)).toBeCloseTo(4000 - Math.PI * 9 * 10, -1);
    // second box is at x = 50
    const xs = parts[1].mesh.positions.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(40);
  });

  it('exports only the selection, and merges when asked', async () => {
    const k = await loadKernel();
    const a = box(0),
      b = box(10);
    expect(levelMeshes(k, [a, b], [b.id])).toHaveLength(1);
    const merged = levelMeshes(k, [a, b], undefined, true);
    expect(merged).toHaveLength(1);
    expect(volume(merged[0].mesh.positions, merged[0].mesh.indices)).toBeCloseTo(30 * 20 * 10, 0);
  });

  it('writes binary STL and 3MF', async () => {
    const k = await loadKernel();
    const parts = levelMeshes(k, [box(0), box(50)]);
    const stl = toSTL(parts.map((p) => p.mesh));
    const tris = parts.reduce((n, p) => n + p.mesh.indices.length / 3, 0);
    expect(stl.byteLength).toBe(84 + 50 * tris);
    expect(new DataView(stl).getUint32(80, true)).toBe(tris);

    const zip = unzipSync(to3MF(parts.map((p, i) => ({ name: `Part ${i + 1}`, color: p.obj.color, mesh: p.mesh }))));
    expect(Object.keys(zip).sort()).toEqual(['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels']);
    const model = strFromU8(zip['3D/3dmodel.model']);
    expect(model.match(/<object /g)).toHaveLength(2);
    expect(model.match(/<triangle /g)).toHaveLength(tris);
    expect(model).toContain('displaycolor="#4F86F7FF"');
  });
});
