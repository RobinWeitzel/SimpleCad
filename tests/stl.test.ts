import { describe, expect, it } from 'vitest';
import { loadKernel } from '../src/geom/kernel';
import { parseSTL, weld } from '../src/io/stl';
import { toSTL } from '../src/io/meshFiles';
import { buildAsset, decodeAsset, encodeAsset, meshManifold, registerAssets, validAsset } from '../src/geom/assets';
import { evaluate, volumeOf } from '../src/geom/evaluate';
import { mirrorObj, worldBox } from '../src/geom/transform';
import { makeShape, withoutUnusedAssets } from '../src/model/doc';
import { sanitizeDoc } from '../src/model/validate';
import type { ShapeObj } from '../src/model/types';

/** A binary STL of a 20 mm box standing at (100, 50, 5), as a CAD tool might export it. */
async function boxSTL(): Promise<ArrayBuffer> {
  const k = await loadKernel();
  const m = evaluate(k, makeShape('box', [0, 0, 0], '#fff'));
  const moved = new Float32Array(m.positions.length);
  for (let i = 0; i < moved.length; i += 3) {
    moved[i] = m.positions[i] + 100;
    moved[i + 1] = m.positions[i + 1] + 50;
    moved[i + 2] = m.positions[i + 2] + 5;
  }
  return toSTL([{ positions: moved, indices: m.indices }]);
}

describe('STL import', () => {
  it('reads binary STL, welds it and stands it on the origin', async () => {
    const mesh = weld(parseSTL(await boxSTL()));
    expect(mesh.positions.length / 3).toBe(8);
    expect(mesh.indices.length / 3).toBe(12);
    expect(mesh.size).toEqual([20, 20, 20]);
    const zs = [...mesh.positions].filter((_, i) => i % 3 === 2);
    expect(Math.min(...zs)).toBe(0);
    const k = await loadKernel();
    const m = meshManifold(k, mesh)!;
    expect(m.volume()).toBeCloseTo(8000);
    m.delete();
  });

  it('reads binary STL with padding after the triangles and a header starting with "solid"', async () => {
    const plain = await boxSTL();
    const padded = new Uint8Array(plain.byteLength + 7);
    padded.set(new Uint8Array(plain));
    padded.set(new TextEncoder().encode('solid box'), 0);
    expect(parseSTL(padded.buffer)).toEqual(parseSTL(plain));
  });

  it('reads ASCII STL and refuses other files', () => {
    const tri = (a: number[], b: number[], c: number[]) =>
      `facet normal 0 0 1\n outer loop\n  vertex ${a.join(' ')}\n  vertex ${b.join(' ')}\n  vertex ${c.join(' ')}\n endloop\nendfacet\n`;
    const text = `solid t\n${tri([0, 0, 0], [1, 0, 0], [0, 1, 0])}${tri([1, 0, 0], [1, 1, 0], [0, 1, 0])}endsolid t\n`;
    expect(parseSTL(new TextEncoder().encode(text).buffer as ArrayBuffer)).toHaveLength(18);
    expect(() => parseSTL(new TextEncoder().encode('hello').buffer as ArrayBuffer)).toThrow('not an STL');
  });

  it('refuses meshes that are not closed, and turns inside-out ones the right way', async () => {
    const k = await loadKernel();
    const mesh = weld(parseSTL(await boxSTL()));
    const open = { ...mesh, indices: mesh.indices.slice(3) }; // one triangle missing
    expect(meshManifold(k, open)).toBeNull();
    const inside = new Uint32Array(mesh.indices);
    for (let i = 0; i < inside.length; i += 3) [inside[i + 1], inside[i + 2]] = [inside[i + 2], inside[i + 1]];
    const m = meshManifold(k, { ...mesh, indices: inside })!;
    expect(m.volume()).toBeCloseTo(8000);
    m.delete();
  });

  it('stores meshes as text and back, with a content id', async () => {
    const mesh = weld(parseSTL(await boxSTL()));
    const { id, asset } = encodeAsset('box', mesh);
    expect(id).toMatch(/^m[0-9a-f]{8}$/);
    expect(encodeAsset('other name', mesh).id).toBe(id);
    const back = decodeAsset(asset);
    expect([...back.positions]).toEqual([...mesh.positions]);
    expect([...back.indices]).toEqual([...mesh.indices]);
    expect(validAsset(asset)).toBe(true);
    expect(validAsset({ ...asset, indices: encodeAsset('x', { ...mesh, indices: new Uint32Array([0, 1, 99]) }).asset.indices })).toBe(
      false,
    );
  });

  it('builds at any size and mirrored, and holes cut it', async () => {
    const k = await loadKernel();
    const { id, asset } = encodeAsset('box', weld(parseSTL(await boxSTL())));
    registerAssets({ [id]: asset });
    const m = buildAsset(k, id, [40, 20, 10], true)!;
    expect(m.volume()).toBeCloseTo(8000);
    m.delete();
    const obj: ShapeObj = { ...makeShape('mesh', [0, 0, 0], '#ffffff'), asset: id, params: { w: 20, d: 20, h: 20 } };
    const pin: ShapeObj = { ...makeShape('cylinder', [0, 0, -1], '#000000'), mode: 'hole', params: { dia: 6, h: 30 } };
    expect(volumeOf(k, obj, [pin])).toBeCloseTo(8000 - Math.PI * 9 * 20, -1);
    // Mirroring keeps the place and marks the mesh mirrored (and back).
    const once = mirrorObj(obj, 'x') as ShapeObj;
    expect(once.flip).toBe(true);
    expect(worldBox(once).min.x).toBeCloseTo(-10);
    expect((mirrorObj(once, 'x') as ShapeObj).flip).toBeUndefined();
  });

  it('documents keep the meshes their objects use, and drop the rest', async () => {
    const a = encodeAsset('a', weld(parseSTL(await boxSTL())));
    const r = sanitizeDoc({
      format: 'simplecad',
      version: 1,
      objects: [
        { kind: 'mesh', asset: a.id, params: { w: 10, d: 10, h: 10 } },
        { kind: 'mesh', asset: 'missing' },
      ],
      assets: { [a.id]: a.asset, unused: a.asset, broken: { name: 'x', positions: 'AAAA', indices: '!!' } },
    })!;
    expect(r.skipped).toBe(1);
    expect(r.doc.objects.map((o) => o.kind)).toEqual(['mesh']);
    expect(Object.keys(r.doc.assets ?? {})).toEqual([a.id]);
    expect(withoutUnusedAssets({ ...r.doc, objects: [] })).not.toHaveProperty('assets');
  });
});
