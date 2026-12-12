import { describe, expect, it } from 'vitest';
import { arrayCopies, arrayStepDeg } from '../src/model/arrays';
import { makeShape } from '../src/model/doc';
import type { ShapeObj } from '../src/model/types';

const box = (x = 0, y = 0): ShapeObj => ({ ...makeShape('box', [x, y, 0], '#ff0000'), params: { w: 10, d: 10, h: 10 } });
const round = (v: number[]) => v.map((x) => Math.round(x * 1000) / 1000 + 0);

describe('arrays', () => {
  it('lines up copies along an axis, either way', () => {
    const a = box();
    const copies = arrayCopies([a], [a.id], { kind: 'line', count: 4, axis: 'x', spacing: 15 });
    expect(copies.map((c) => c.pos)).toEqual([
      [15, 0, 0],
      [30, 0, 0],
      [45, 0, 0],
    ]);
    expect(new Set([a.id, ...copies.map((c) => c.id)]).size).toBe(4);
    const down = arrayCopies([a], [a.id], { kind: 'line', count: 2, axis: 'z', spacing: -12 });
    expect(down[0].pos).toEqual([0, 0, -12]);
  });

  it('copies several objects together, keeping them apart', () => {
    const a = box(0),
      b = box(20);
    const copies = arrayCopies([a, b], [a.id, b.id], { kind: 'line', count: 3, axis: 'y', spacing: 30 });
    expect(copies.map((c) => c.pos)).toEqual([
      [0, 30, 0],
      [20, 30, 0],
      [0, 60, 0],
      [20, 60, 0],
    ]);
  });

  it('spreads copies round a full circle, turning them with it', () => {
    const a = box(30, 0);
    const copies = arrayCopies([a], [a.id], { kind: 'circle', count: 4, angle: 360, center: [0, 0], turn: true });
    expect(copies.map((c) => round(c.pos))).toEqual([
      [0, 30, 0],
      [-30, 0, 0],
      [0, -30, 0],
    ]);
    expect(copies.map((c) => round([c.rot[2]]))).toEqual([[90], [180], [-90]]);
  });

  it('puts copies at both ends of a partial arc, and can keep their orientation', () => {
    const spec = { kind: 'circle' as const, count: 3, angle: 90, center: [10, 0] as [number, number], turn: false };
    expect(arrayStepDeg(spec)).toBe(45);
    const a = box(20, 0);
    const copies = arrayCopies([a], [a.id], spec);
    expect(round(copies[1].pos)).toEqual([10, 10, 0]);
    expect(copies.every((c) => c.rot.every((r) => r === 0))).toBe(true);
  });

  it('gives group parts fresh ids too', () => {
    const g = { ...box(), kind: 'group' as const, children: [box(), box(5)] } as unknown as import('../src/model/types').Obj;
    const [copy] = arrayCopies([g], [g.id], { kind: 'line', count: 2, axis: 'x', spacing: 10 });
    if (copy.kind !== 'group' || g.kind !== 'group') throw new Error('group expected');
    expect(copy.children.map((c) => c.id)).not.toEqual(g.children.map((c) => c.id));
  });
});
