import { describe, expect, it } from 'vitest';
import { loadKernel } from '../src/geom/kernel';

describe('kernel', () => {
  it('loads and computes a boolean', async () => {
    const k = await loadKernel();
    const box = k.Manifold.cube([20, 20, 10], true);
    const hole = k.Manifold.cylinder(20, 3, 3, 64, true);
    const r = box.subtract(hole);
    const expected = 20 * 20 * 10 - Math.PI * 9 * 10;
    expect(r.volume()).toBeCloseTo(expected, -1);
    for (const m of [box, hole, r]) m.delete();
  });
});
