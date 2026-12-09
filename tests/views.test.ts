import { describe, expect, it } from 'vitest';
import { fitDistance, viewDirection, viewPosition } from '../src/geom/views';
import { len3 } from '../src/geom/vec';

describe('views', () => {
  it('directions are unit length', () => {
    for (const v of ['top', 'front', 'right', 'iso'] as const) {
      expect(len3(viewDirection(v))).toBeCloseTo(1);
    }
  });

  it('front view looks from -Y, top view from above', () => {
    expect(viewPosition('front', [0, 0, 0], 100)).toEqual([0, -100, 0]);
    expect(viewDirection('top')[2]).toBeCloseTo(1);
  });

  it('fit distance grows when the view is narrow', () => {
    const wide = fitDistance(50, 45, 2);
    const narrow = fitDistance(50, 45, 0.5);
    expect(narrow).toBeGreaterThan(wide);
    // Sphere exactly fills the vertical half-angle.
    expect(Math.asin(50 / wide)).toBeCloseTo((45 * Math.PI) / 360);
  });
});
