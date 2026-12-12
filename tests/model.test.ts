import { describe, expect, it } from 'vitest';
import { emptyDoc } from '../src/model/types';
import { addObjects, duplicateObjs, makeShape, nextColor, PALETTE, removeObjects, updateObjects } from '../src/model/doc';
import { History } from '../src/model/history';
import { defaultParams, normalizeParams, screwSize, shapeBottom, shapeSize, SHAPE_KINDS, SHAPES } from '../src/model/shapes';
import { snap } from '../src/geom/snap';
import { loadKernel } from '../src/geom/kernel';
import { volumeOf } from '../src/geom/evaluate';
import { buildShapeMesh, meshBounds, shapeKey } from '../src/geom/meshes';

describe('doc ops', () => {
  it('add, update, remove without mutating', () => {
    const d0 = emptyDoc();
    const a = makeShape('box', [0, 0, 0], '#fff');
    const b = makeShape('sphere', [10, 0, 0], '#000');
    const d1 = addObjects(d0, [a, b]);
    expect(d0.objects).toHaveLength(0);
    const d2 = updateObjects(d1, [a.id], (o) => ({ ...o, pos: [5, 5, 0] }));
    expect(d2.objects[0].pos).toEqual([5, 5, 0]);
    expect(d1.objects[0].pos).toEqual([0, 0, 0]);
    expect(d2.objects[1]).toBe(d1.objects[1]); // shared
    expect(removeObjects(d2, [a.id]).objects.map((o) => o.id)).toEqual([b.id]);
  });

  it('picks the next colour from the level being added to', () => {
    const three = [0, 1, 2].map((i) => makeShape('box', [i * 30, 0, 0], PALETTE[i]));
    expect(nextColor(three)).toBe(PALETTE[3]);
    expect(nextColor([])).toBe(PALETTE[0]);
  });

  it('duplicate gives new ids and offsets', () => {
    const a = makeShape('box', [0, 0, 0], '#fff');
    const { objs, ids } = duplicateObjs([a], [a.id], [10, 10, 0]);
    expect(objs).toHaveLength(2);
    expect(ids[0]).not.toBe(a.id);
    expect(objs[1].pos).toEqual([10, 10, 0]);
  });
});

describe('history', () => {
  it('undo and redo snapshots', () => {
    const h = new History<number>();
    h.push(1); // 1 → 2
    h.push(2); // 2 → 3
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBe(1);
    expect(h.undo(1)).toBeUndefined();
    expect(h.redo(1)).toBe(2);
    h.push(2); // new branch clears redo
    expect(h.canRedo).toBe(false);
  });
});

describe('snap', () => {
  it('rounds to the grid', () => {
    expect(snap(12.4, 5)).toBe(10);
    expect(snap(-2.6, 5)).toBe(-5);
    expect(snap(-2.4, 5)).toBe(0);
    expect(snap(3.3, 0)).toBe(3.3);
  });
});

describe('shapes', () => {
  it('normalizes params', () => {
    expect(normalizeParams('box', { w: -3 })).toEqual({ w: 0.1, d: 20, h: 20, r: 0 });
    expect(normalizeParams('prism', { n: 5.6 }).n).toBe(6);
  });

  it('every shape builds a valid solid from its bottom whose bounds match its size', async () => {
    const k = await loadKernel();
    const variants = SHAPE_KINDS.flatMap((kind) =>
      [defaultParams(kind), { ...defaultParams(kind), n: 5, r: 4, top: 8, wall: 3 }].map((p) => [kind, p] as const),
    );
    for (const [kind, p] of variants) {
      const m = SHAPES[kind].build(k, normalizeParams(kind, p));
      expect(m.status(), kind).toBe('NoError');
      expect(m.volume(), kind).toBeGreaterThan(0);
      m.delete();
      const b = meshBounds(buildShapeMesh(k, kind, p));
      const s = shapeSize(kind, p);
      const z0 = shapeBottom(kind, p);
      expect(z0 === 0 || !!SHAPES[kind].hangs, kind).toBe(true);
      expect(b.min[2], kind).toBeCloseTo(z0);
      expect(b.max[2], kind).toBeCloseTo(z0 + s[2], 1);
      expect(b.max[0] - b.min[0], kind).toBeCloseTo(s[0], 0);
      expect(b.max[1] - b.min[1], kind).toBeCloseTo(s[1], 0);
      expect((b.min[0] + b.max[0]) / 2, kind).toBeCloseTo(0); // symmetric across x = 0
    }
  });

  it('rounded box and tube volumes', async () => {
    const k = await loadKernel();
    const rb = SHAPES.box.build(k, { w: 20, d: 20, h: 10, r: 5 });
    expect(rb.volume()).toBeCloseTo((400 - (4 - Math.PI) * 25) * 10, -1);
    const tb = SHAPES.tube.build(k, { dia: 20, wall: 2, h: 10 });
    expect(tb.volume()).toBeCloseTo(Math.PI * (100 - 64) * 10, -1);
    rb.delete();
    tb.delete();
  });

  it('cache key depends only on normalized params', () => {
    expect(shapeKey('box', { w: 10, d: 20, h: 30 })).toBe(shapeKey('box', { h: 30, w: 10, d: 20, junk: 1 }));
  });
});

describe('profile shapes', () => {
  const vol = async (kind: Parameters<typeof normalizeParams>[0], p: Record<string, number>) => {
    const k = await loadKernel();
    const m = SHAPES[kind].build(k, normalizeParams(kind, p));
    const v = m.volume();
    m.delete();
    return v;
  };

  it('L, U and T profiles have the expected cross-sections', async () => {
    expect(await vol('lprofile', { l: 50, w: 20, h: 30, t: 4 })).toBeCloseTo(50 * (20 * 4 + (30 - 4) * 4), 0);
    expect(await vol('uprofile', { l: 50, w: 20, h: 15, t: 2 })).toBeCloseTo(50 * (20 * 2 + 2 * (15 - 2) * 2), 0);
    expect(await vol('tprofile', { l: 50, w: 20, h: 30, t: 4 })).toBeCloseTo(50 * (20 * 4 + (30 - 4) * 4), 0);
  });

  it('a profile wall too thick for its size still builds', async () => {
    expect(await vol('uprofile', { l: 10, w: 10, h: 10, t: 50 })).toBeGreaterThan(0);
  });

  it('a slot is a rectangle with round ends', async () => {
    expect(await vol('slot', { l: 30, w: 10, h: 5 })).toBeCloseTo((20 * 10 + Math.PI * 25) * 5, -1);
    // Shorter than wide: just a round peg.
    expect(shapeSize('slot', { l: 4, w: 10, h: 5 })).toEqual([10, 10, 5]);
  });

  it('screw holes use standard clearance and counterbore sizes', () => {
    expect(screwSize(3)).toEqual({ clearance: 3.4, bore: 6.5, depth: 3.4 });
    expect(screwSize(4)).toEqual({ clearance: 4.5, bore: 8, depth: 4.4 });
    const between = screwSize(3.5);
    expect(between.clearance).toBeCloseTo(3.95);
    expect(screwSize(12).bore).toBe(20);
    // New screw holes are holes, hanging below where they are placed.
    expect(makeShape('screw', [0, 0, 0], '#000000').mode).toBe('hole');
    expect(makeShape('slot', [0, 0, 0], '#000000').mode).toBe('solid');
    expect(shapeBottom('screw', { m: 3, h: 16 })).toBe(-16);
  });

  it('a screw hole placed on a plate cuts a counterbored hole into it', async () => {
    const k = await loadKernel();
    const plate = { ...makeShape('box', [0, 0, 0], '#ffffff'), params: { w: 40, d: 40, h: 10 } };
    const screw = { ...makeShape('screw', [0, 0, 10], '#000000'), params: { m: 3, h: 16 } }; // on the top face
    const s = screwSize(3);
    const expected = 40 * 40 * 10 - Math.PI * (s.bore / 2) ** 2 * s.depth - Math.PI * (s.clearance / 2) ** 2 * (10 - s.depth);
    expect(volumeOf(k, plate, [screw])).toBeCloseTo(expected, -1);
  });
});
