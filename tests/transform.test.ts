import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { closestOnLine, facingPlane, floorBelowRay, resize, rotateWorld, rotForNormal, worldBox } from '../src/geom/transform';
import { makeShape } from '../src/model/doc';
import type { ShapeObj } from '../src/model/types';

const box = (): ShapeObj => ({ ...makeShape('box', [0, 0, 0], '#fff'), params: { w: 20, d: 10, h: 30 } });
const arr = (v: THREE.Vector3) => v.toArray().map((x) => Math.round(x * 1000) / 1000 + 0);

describe('resize', () => {
  it('keeps the opposite side fixed', () => {
    const r = resize(box(), 'x', 1, 40);
    expect(r.params.w).toBe(40);
    expect(arr(worldBox(r).min)[0]).toBe(-10);
    expect(arr(worldBox(r).max)[0]).toBe(30);
    const l = resize(box(), 'y', -1, 30);
    expect(arr(worldBox(l).max)[1]).toBe(5);
  });

  it('grows height upwards and respects rotation', () => {
    const turned = { ...box(), rot: [0, 0, 90] as [number, number, number] };
    const r = resize(turned, 'x', 1, 40); // local x now points along world +y
    const b = worldBox(r);
    expect(arr(b.min)[1]).toBe(-10);
    expect(arr(b.max)[1]).toBe(30);
    expect(resize(box(), 'z', 1, 50).pos).toEqual([0, 0, 0]);
  });

  it('clamps to the minimum size', () => {
    expect(resize(box(), 'x', 1, -5).params.w).toBe(0.1);
  });
});

describe('resize linked and clamped shapes', () => {
  it('grows a cone that is wider at the top, keeping its proportions', () => {
    const cone: ShapeObj = { ...makeShape('cone', [0, 0, 0], '#fff'), params: { dia: 10, top: 30, h: 20 } };
    const r = resize(cone, 'x', 1, 60);
    expect(r.params).toEqual({ dia: 20, top: 60, h: 20 });
    expect(worldBox(r).max.x - worldBox(r).min.x).toBeCloseTo(60);
  });

  it('a pointed cone keeps its point', () => {
    const cone: ShapeObj = { ...makeShape('cone', [0, 0, 0], '#fff'), params: { dia: 20, top: 0, h: 20 } };
    expect(resize(cone, 'x', 1, 30).params).toEqual({ dia: 30, top: 0, h: 20 });
  });

  it("a ring's height is its real (clamped) thickness", () => {
    const ring: ShapeObj = { ...makeShape('torus', [0, 0, 0], '#fff'), params: { dia: 20, t: 50 } };
    expect(worldBox(ring).max.z).toBeCloseTo(9.99);
  });
});

describe('rotateWorld', () => {
  it('tips a box over about its centre and keeps it on the floor', () => {
    const r = rotateWorld(box(), 'x', 90);
    const b = worldBox(r);
    expect(arr(b.min)[2]).toBe(0);
    expect(arr(b.max)[2]).toBe(10); // depth is now the height
    expect(arr(b.getSize(new THREE.Vector3()))).toEqual([20, 30, 10]);
    const c = b.getCenter(new THREE.Vector3());
    expect(arr(c).slice(0, 2)).toEqual([0, 0]);
  });

  it('spins about Z in place', () => {
    const r = rotateWorld(box(), 'z', 90);
    expect(r.rot).toEqual([0, 0, 90]);
    expect(arr(worldBox(r).getSize(new THREE.Vector3()))).toEqual([10, 20, 30]);
    expect(r.pos).toEqual([0, 0, 0]);
  });
});

describe('faces and lines', () => {
  it('stands a shape on a side face', () => {
    const o = { ...box(), rot: rotForNormal([1, 0, 0]) };
    const b = worldBox(o);
    expect(arr(b.min)[0]).toBe(0); // grows out along +x
    expect(arr(b.max)[0]).toBe(30);
  });

  it('finds the closest point on a line to a ray', () => {
    const ray = new THREE.Ray(new THREE.Vector3(5, -100, 7), new THREE.Vector3(0, 1, 0));
    expect(closestOnLine(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), ray)).toBeCloseTo(5);
    expect(closestOnLine(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), ray)).toBeNull();
  });
});

import { snapOnFace } from '../src/tools/placeTool';
describe('snapOnFace', () => {
  it('snaps the in-plane coordinates only', () => {
    expect(snapOnFace([12.3, 7.4, 20.00001], [0, 0, 1], 5)).toEqual([10, 5, 20]);
    expect(snapOnFace([10.0004, 7.4, 13], [1, 0, 0], 5)).toEqual([10, 5, 15]);
  });
});

describe('floor point in side views', () => {
  it('drops a level ray to the floor at the depth of the target', () => {
    // Orthographic front view: every ray runs along +Y and never meets the floor.
    const ray = new THREE.Ray(new THREE.Vector3(12, -500, 30), new THREE.Vector3(0, 1, 0));
    expect(ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3())).toBeNull();
    const p = floorBelowRay(ray, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 7, 10));
    expect(arr(p!)).toEqual([12, 7, 0]);
  });

  it('has no facing plane when looking straight down', () => {
    expect(facingPlane(new THREE.Vector3(0, 0, -1), new THREE.Vector3())).toBeNull();
    const pl = facingPlane(new THREE.Vector3(1, 0, -0.2), new THREE.Vector3(5, 0, 0))!;
    expect(arr(pl.normal)).toEqual([1, 0, 0]);
    expect(pl.distanceToPoint(new THREE.Vector3(5, 3, 9))).toBeCloseTo(0);
  });
});

