import { describe, expect, it } from 'vitest';
import { emptyDoc } from '../src/model/types';
import { addObjects, duplicate, makeShape, removeObjects, updateObjects } from '../src/model/doc';
import { History } from '../src/model/history';
import { defaultParams, normalizeParams, SHAPE_KINDS, SHAPES } from '../src/model/shapes';
import { snap } from '../src/geom/snap';
import { loadKernel } from '../src/geom/kernel';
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

  it('duplicate gives new ids and offsets', () => {
    const a = makeShape('box', [0, 0, 0], '#fff');
    const { doc, ids } = duplicate(addObjects(emptyDoc(), [a]), [a.id], [10, 10, 0]);
    expect(doc.objects).toHaveLength(2);
    expect(ids[0]).not.toBe(a.id);
    expect(doc.objects[1].pos).toEqual([10, 10, 0]);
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
    expect(normalizeParams('box', { w: -3 })).toEqual({ w: 0.1, d: 20, h: 20 });
  });

  it('every shape builds a valid solid sitting on z = 0', async () => {
    const k = await loadKernel();
    for (const kind of SHAPE_KINDS) {
      const m = SHAPES[kind].build(k, defaultParams(kind));
      expect(m.status()).toBe('NoError');
      expect(m.volume()).toBeGreaterThan(0);
      m.delete();
      const b = meshBounds(buildShapeMesh(k, kind, defaultParams(kind)));
      expect(b.min[2]).toBeCloseTo(0);
      expect(b.max[2]).toBeCloseTo(20);
      expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(0);
    }
  });

  it('cache key depends only on normalized params', () => {
    expect(shapeKey('box', { w: 10, d: 20, h: 30 })).toBe(shapeKey('box', { h: 30, w: 10, d: 20, junk: 1 }));
  });
});
