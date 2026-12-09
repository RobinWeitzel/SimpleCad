import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { alignObjs, editLevel, groupObjs, levelMatrix, levelObjects, makeShape, ungroupObjs, addObjects } from '../src/model/doc';
import { emptyDoc, type Obj, type ShapeObj } from '../src/model/types';
import { mirrorObj, worldBox, objMatrix } from '../src/geom/transform';

const box = (x: number, y: number, z = 0, w = 10): ShapeObj => ({ ...makeShape('box', [x, y, z], '#111'), params: { w, d: 10, h: 10 } });
const r = (v: THREE.Vector3) => v.toArray().map((n) => Math.round(n * 1000) / 1000 + 0);

describe('group / ungroup', () => {
  it('groups around the footprint centre and round-trips', () => {
    const a = box(0, 0), b = box(30, 10, 5);
    const g = groupObjs([a, b], [a.id, b.id])!;
    expect(g.objs).toHaveLength(1);
    const grp = g.objs[0];
    expect(grp.kind).toBe('group');
    expect(grp.pos).toEqual([15, 5, 0]);
    expect(r(worldBox(grp).min)).toEqual([-5, -5, 0]);
    expect(r(worldBox(grp).max)).toEqual([35, 15, 15]);
    const u = ungroupObjs(g.objs, grp.id)!;
    expect(u.objs.map((o) => o.pos)).toEqual([[0, 0, 0], [30, 10, 5]]);
  });

  it('keeps world placement when ungrouping a moved, turned group', () => {
    const a = box(10, 0), b = box(-10, 0);
    const g = groupObjs([a, b], [a.id, b.id])!;
    const turned = { ...g.objs[0], pos: [100, 0, 0] as [number, number, number], rot: [0, 0, 90] as [number, number, number] };
    const u = ungroupObjs([turned], turned.id)!;
    expect(u.objs[0].pos).toEqual([100, 10, 0]);
    expect(u.objs[0].rot).toEqual([0, 0, 90]);
  });

  it('stands the group on its solid parts, not on holes poking out', () => {
    const plate = box(0, 0);
    const hole: ShapeObj = { ...makeShape('cylinder', [0, 0, -2], '#000'), mode: 'hole', params: { dia: 4, h: 14 } };
    const g = groupObjs([plate, hole], [plate.id, hole.id])!.objs[0];
    expect(g.pos).toEqual([0, 0, 0]);
  });

  it('ungrouping a hole group makes its parts holes', () => {
    const a = box(0, 0), b = box(20, 0);
    const g = groupObjs([a, b], [a.id, b.id])!;
    const hole = { ...g.objs[0], mode: 'hole' as const };
    expect(ungroupObjs([hole], hole.id)!.objs.every((o) => o.mode === 'hole')).toBe(true);
  });
});

describe('levels', () => {
  it('edits inside a group', () => {
    const a = box(0, 0), b = box(20, 0);
    const g = groupObjs([a, b], [a.id, b.id])!;
    const doc = addObjects(emptyDoc(), g.objs);
    const path = [g.id];
    expect(levelObjects(doc, path)).toHaveLength(2);
    const d2 = editLevel(doc, path, (objs) => objs.slice(1));
    expect((d2.objects[0] as Extract<Obj, { kind: 'group' }>).children).toHaveLength(1);
    expect(r(new THREE.Vector3().applyMatrix4(levelMatrix(doc, path)))).toEqual([10, 0, 0]);
    expect(levelObjects(doc, ['nope'])).toBeNull();
  });
});

describe('align', () => {
  it('aligns to the first object', () => {
    const a = box(0, 0, 0, 10), b = box(50, 3, 0, 30);
    const out = alignObjs([a, b], [a.id, b.id], 'x', 'max');
    expect(r(worldBox(out[1]).max)[0]).toBe(5);
    const mid = alignObjs([a, b], [a.id, b.id], 'y', 'mid');
    expect(mid[1].pos[1]).toBe(0);
  });
});

describe('mirror', () => {
  it('mirrors a shape in place and a group across its centre', () => {
    const a = { ...box(0, 0), rot: [0, 0, 30] as [number, number, number] };
    const m = mirrorObj(a, 'x');
    expect(m.rot[2]).toBeCloseTo(-30);
    expect(m.pos).toEqual([0, 0, 0]);
    // a group of a tall box at left and a short one at right
    const tall: ShapeObj = { ...box(-20, 0), params: { w: 10, d: 10, h: 40 } };
    const short = box(20, 0);
    const g = groupObjs([tall, short], [tall.id, short.id])!.objs[0];
    const mg = mirrorObj(g, 'x');
    // the tall one should now be at world x = +20
    const kids = (mg as Extract<Obj, { kind: 'group' }>).children;
    const world = kids.map((k) => new THREE.Vector3().applyMatrix4(objMatrix(mg).multiply(objMatrix(k))));
    const tallKid = kids.findIndex((k) => k.id === tall.id);
    expect(r(world[tallKid])).toEqual([20, 0, 0]);
    expect(r(worldBox(mg).min)).toEqual(r(worldBox(g).min));
    expect(new THREE.Matrix4().copy(objMatrix(mg)).determinant()).toBeCloseTo(1);
  });
});

import { arrayObjs, arrayStepAngle } from '../src/model/doc';
describe('arrays', () => {
  it('linear copies at a step', () => {
    const a = box(0, 0);
    const r = arrayObjs([a], [a.id], { kind: 'linear', count: 4, step: [15, 0, 2] });
    expect(r.objs.map((o) => o.pos)).toEqual([[0, 0, 0], [15, 0, 2], [30, 0, 4], [45, 0, 6]]);
    expect(new Set(r.objs.map((o) => o.id)).size).toBe(4);
  });

  it('circular copies around a centre, facing outwards', () => {
    const a = box(20, 0);
    const r = arrayObjs([a], [a.id], { kind: 'circular', count: 4, angle: 360, center: [0, 0] });
    const ps = r.objs.map((o) => o.pos.map((v) => Math.round(v) + 0));
    expect(ps).toEqual([[20, 0, 0], [0, 20, 0], [-20, 0, 0], [0, -20, 0]]);
    expect(r.objs[1].rot[2]).toBeCloseTo(90);
  });

  it('spreads a full turn evenly and a partial sweep end to end', () => {
    expect(arrayStepAngle(6, 360)).toBe(60);
    expect(arrayStepAngle(3, 90)).toBe(45);
  });
});
