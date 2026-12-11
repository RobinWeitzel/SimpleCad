import { describe, expect, it } from 'vitest';
import { clipPlanes, fitDistance, screenAxes, viewDirection, viewPosition } from '../src/geom/views';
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

describe('screenAxes', () => {
  const fwd = (name: 'top' | 'front' | 'right' | 'iso') => viewDirection(name).map((v) => -v) as [number, number, number];
  it('matches the world axes in the front and top views', () => {
    expect(screenAxes(fwd('front'))).toEqual({ right: [1, 0, 0], away: [0, 1, 0] });
    expect(screenAxes(fwd('top'))).toEqual({ right: [1, 0, 0], away: [0, 1, 0] });
  });
  it('follows the camera round', () => {
    // Right view looks along −X: screen-right is +Y, ahead is −X.
    expect(screenAxes(fwd('right'))).toEqual({ right: [0, 1, 0], away: [-1, 0, 0] });
    // Seen from behind (looking along −Y), left and right swap.
    expect(screenAxes([0, -1, -0.5])).toEqual({ right: [-1, 0, 0], away: [0, -1, 0] });
    // Straight down with no tilt still gives a usable pair.
    expect(screenAxes([0, 0, -1])).toEqual({ right: [1, 0, 0], away: [0, 1, 0] });
  });
});

describe('clipPlanes', () => {
  it('moves the near plane out with the zoom, within limits', () => {
    expect(clipPlanes(10).near).toBe(0.1); // the closest zoom
    expect(clipPlanes(300).near).toBe(3);
    expect(clipPlanes(5000).near).toBe(50); // the farthest zoom
    for (const d of [10, 300, 5000]) {
      const { near, far } = clipPlanes(d);
      expect(near).toBeLessThan(d / 50); // the target is never clipped
      expect(far).toBeGreaterThanOrEqual(d * 2); // nor what lies behind it
      expect(far / near).toBeLessThanOrEqual(1e5); // the old fixed planes' ratio, or better
    }
  });
});
