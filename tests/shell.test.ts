import { describe, expect, it } from 'vitest';
import { loadKernel } from '../src/geom/kernel';
import { geometryKey } from '../src/geom/evaluate';
import { buildShape } from '../src/model/shapes';
import { sanitizeDoc } from '../src/model/validate';
import { makeShape } from '../src/model/doc';
import type { Shell, ShapeKind } from '../src/model/types';

const volume = async (kind: ShapeKind, params: Record<string, number>, shell?: Shell) => {
  const k = await loadKernel();
  const m = buildShape(k, kind, params, shell);
  const v = m.volume();
  expect(m.status()).toBe('NoError');
  m.delete();
  return v;
};

/** Within 1%: curved shapes are faceted (64 segments), a little under the true volume. */
const near = (v: number, expected: number) => expect(Math.abs(v / expected - 1)).toBeLessThan(0.01);

describe('shell', () => {
  it('hollows a box, open at the top or closed', async () => {
    const p = { w: 20, d: 20, h: 20, r: 0 };
    expect(await volume('box', p, { wall: 2, open: true })).toBeCloseTo(8000 - 16 * 16 * 18, 0);
    expect(await volume('box', p, { wall: 2, open: false })).toBeCloseTo(8000 - 16 * 16 * 16, 0);
  });

  it('hollows a cylinder into a cup', async () => {
    near(await volume('cylinder', { dia: 20, h: 20 }, { wall: 2, open: true }), Math.PI * (100 * 20 - 64 * 18));
  });

  it('a sphere and a ring are always closed', async () => {
    const sphere = (4 / 3) * Math.PI * (1000 - 512);
    near(await volume('sphere', { dia: 20 }, { wall: 2, open: true }), sphere);
    // Ring: centre-line radius R = (30 − 6)/2 = 12, tube radius 3 → 2.
    near(await volume('torus', { dia: 30, t: 6 }, { wall: 1, open: false }), 2 * Math.PI ** 2 * 12 * (9 - 4));
  });

  it('a wall too thick for the shape, or an unsupported shape, stays solid', async () => {
    expect(await volume('box', { w: 10, d: 10, h: 10, r: 0 }, { wall: 6, open: false })).toBeCloseTo(1000, 0);
    const wedge = await volume('wedge', { w: 20, d: 20, h: 20 });
    expect(await volume('wedge', { w: 20, d: 20, h: 20 }, { wall: 2, open: true })).toBeCloseTo(wedge, 3);
  });

  it('is part of the cache key, and kept or dropped when files load', () => {
    const b = makeShape('box', [0, 0, 0], '#ffffff');
    expect(geometryKey({ ...b, shell: { wall: 2, open: true } })).not.toBe(geometryKey(b));
    expect(geometryKey({ ...b, shell: { wall: 2, open: true } })).not.toBe(geometryKey({ ...b, shell: { wall: 2, open: false } }));
    const r = sanitizeDoc({
      format: 'simplecad',
      version: 1,
      objects: [
        { kind: 'box', shell: { wall: 2, open: true } },
        { kind: 'box', shell: { wall: -1 } },
        { kind: 'wedge', shell: { wall: 2, open: true } },
      ],
    })!;
    expect(r.doc.objects.map((o) => ('shell' in o ? o.shell : undefined))).toEqual([{ wall: 2, open: true }, undefined, undefined]);
  });
});
