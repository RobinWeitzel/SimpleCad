import { describe, expect, it } from 'vitest';
import { loadKernel } from '../src/geom/kernel';
import { cutterKey, evaluate, volumeOf, MeshCache } from '../src/geom/evaluate';
import { groupObjs, makeShape } from '../src/model/doc';
import type { ShapeObj } from '../src/model/types';

const box = (x: number, y: number, z = 0): ShapeObj => ({ ...makeShape('box', [x, y, z], '#ff0000'), params: { w: 20, d: 20, h: 10 } });
const pin = (x: number, mode: 'solid' | 'hole' = 'hole'): ShapeObj => ({
  ...makeShape('cylinder', [x, 0, -1], '#00ff00'),
  mode,
  params: { dia: 6, h: 12 },
});

describe('evaluate', () => {
  it('a sibling hole cuts a solid', async () => {
    const k = await loadKernel();
    const v = volumeOf(k, box(0, 0), [pin(0)]);
    expect(v).toBeCloseTo(20 * 20 * 10 - Math.PI * 9 * 10, -1);
  });

  it('a group subtracts its holes and keeps part colours', async () => {
    const k = await loadKernel();
    const a = box(0, 0),
      b = { ...box(20, 0), color: '#0000ff' },
      h = pin(0);
    const g = groupObjs([a, b, h], [a.id, b.id, h.id])!.objs[0];
    expect(volumeOf(k, g)).toBeCloseTo(2 * 4000 - Math.PI * 9 * 10, -1);
    const m = evaluate(k, g);
    // red, blue, and cut faces in the fallback (first solid's) colour
    expect(new Set(m.colors)).toEqual(new Set(['#ff0000', '#0000ff']));
    expect(m.triColor.length).toBe(m.indices.length / 3);
  });

  it('a hole group cuts as one', async () => {
    const k = await loadKernel();
    const h1 = pin(-5),
      h2 = pin(5);
    const hg = { ...groupObjs([h1, h2], [h1.id, h2.id])!.objs[0], mode: 'hole' as const };
    expect(volumeOf(k, box(0, 0), [hg])).toBeCloseTo(4000 - 2 * Math.PI * 9 * 10, -1);
  });

  it('caches by content, not position', async () => {
    const k = await loadKernel();
    const c = new MeshCache();
    const a = c.get(k, box(0, 0), []);
    const b = c.get(k, box(50, 50), []);
    expect(b.mesh).toBe(a.mesh);
    const cut = c.get(k, box(0, 0), [pin(0)]);
    const cutMoved = c.get(k, box(50, 0), [pin(50)]);
    expect(cutMoved.mesh).toBe(cut.mesh);
    expect(c.get(k, box(0, 0), [pin(3)]).mesh).not.toBe(cut.mesh);
  });

  it('tells cutters turned +θ and −θ apart', async () => {
    const k = await loadKernel();
    const plate: ShapeObj = { ...makeShape('box', [0, 0, 0], '#ffffff'), params: { w: 60, d: 60, h: 10 } };
    const wedge = (deg: number): ShapeObj => ({
      ...makeShape('wedge', [10, 0, -1], '#000000'),
      mode: 'hole',
      rot: [0, 0, deg],
      params: { w: 30, d: 30, h: 20 },
    });
    // Same rotation written two ways: same key; mirrored rotations: different keys.
    expect(cutterKey(plate, wedge(165))).toBe(cutterKey(plate, wedge(-195)));
    expect(cutterKey(plate, wedge(165))).not.toBe(cutterKey(plate, wedge(-165)));
    const c = new MeshCache();
    expect(c.get(k, plate, [wedge(165)]).mesh).not.toBe(c.get(k, plate, [wedge(-165)]).mesh);
  });
});
