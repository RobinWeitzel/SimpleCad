import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { loadKernel, type Kernel } from '../src/geom/kernel';
import { MeshCache } from '../src/geom/evaluate';
import { SceneView, LIVE_CUT_MS } from '../src/view/sceneView';
import { emptyDoc, type Doc, type Obj, type ShapeObj } from '../src/model/types';
import { groupObjs, makeShape } from '../src/model/doc';

let k: Kernel;
beforeAll(async () => {
  k = await loadKernel();
});
afterEach(() => {
  vi.useRealTimers();
});

const box = (id: string, x = 0): ShapeObj => ({ ...makeShape('box', [x, 0, 0], '#ff0000'), id, params: { w: 20, d: 20, h: 10 } });
const pin = (id: string, x = 0): ShapeObj => ({
  ...makeShape('cylinder', [x, 0, -1], '#00ff00'),
  id,
  mode: 'hole',
  params: { dia: 6, h: 12 },
});
const doc = (objects: Obj[]): Doc => ({ ...emptyDoc(), objects });

/** Mesh of a node, by object id. */
const meshOf = (v: SceneView, id: string) => v.pickables().find((m) => m.userData.id === id) as THREE.Mesh | undefined;
const triangles = (m: THREE.Mesh | undefined) => (m ? m.geometry.getAttribute('position').count / 3 : 0);

describe('SceneView', () => {
  it('adds, updates and removes nodes with the document', () => {
    const v = new SceneView(k);
    v.sync(doc([box('a'), box('b', 40)]), []);
    expect(v.pickables().map((m) => m.userData.id)).toEqual(['a', 'b']);
    v.sync(doc([box('b', 40)]), []);
    expect(v.pickables().map((m) => m.userData.id)).toEqual(['b']);
  });

  it('leaves hidden objects out of the bounds (Fit, section range)', () => {
    const v = new SceneView(k);
    v.sync(doc([box('a'), { ...box('b', 200), hidden: true }]), []);
    const b = v.allBounds();
    expect(b.min.x).toBeCloseTo(-10);
    expect(b.max.x).toBeCloseTo(10);
  });

  it('draws a group whose parts are all hidden as nothing, without failing', () => {
    const v = new SceneView(k);
    const g = groupObjs(
      [
        { ...box('a'), hidden: true },
        { ...box('b', 40), hidden: true },
      ],
      ['a', 'b'],
    )!.objs[0];
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    v.sync(doc([g, box('c', 100)]), []);
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
    expect(v.allBounds().min.x).toBeCloseTo(90);
  });

  it('shares geometry between equal shapes and keeps it when moving', () => {
    const v = new SceneView(k);
    v.sync(doc([box('a'), box('b', 40)]), []);
    const g = meshOf(v, 'a')!.geometry;
    expect(meshOf(v, 'b')!.geometry).toBe(g);
    v.sync(doc([box('a', 100), box('b', 40)]), []);
    expect(meshOf(v, 'a')!.geometry).toBe(g);
    expect(meshOf(v, 'a')!.parent!.position.x).toBe(100);
  });

  it('cuts solids with overlapping holes and draws holes as ghosts', () => {
    const v = new SceneView(k);
    v.sync(doc([box('a')]), []);
    const plain = triangles(meshOf(v, 'a'));
    v.sync(doc([box('a'), pin('h')]), []);
    expect(triangles(meshOf(v, 'a'))).toBeGreaterThan(plain);
    const ghost = meshOf(v, 'h')!;
    expect((ghost.material as THREE.Material).transparent).toBe(true);
    v.setShowHoles(false);
    expect(ghost.visible).toBe(false);
    v.setSelection(['h']);
    expect(ghost.visible).toBe(true); // a selected hole always shows
    v.setCleanView(true);
    expect(ghost.visible).toBe(false); // never in images
  });

  it('hides hidden objects and skips one that cannot be built', () => {
    const v = new SceneView(k);
    const bad = { ...box('bad'), kind: 'nope' } as unknown as Obj;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    v.sync(doc([{ ...box('a'), hidden: true }, bad, box('b', 40)]), []);
    expect(v.pickables().map((m) => m.userData.id)).toEqual(['b']);
  });

  it('shows the rest of the scene faded while editing inside a group', () => {
    const r = groupObjs([box('a'), box('b', 30)], ['a', 'b'])!;
    const d = doc([...r.objs, box('c', 100)]);
    const v = new SceneView(k);
    v.sync(d, [r.id]);
    expect(
      v
        .pickables()
        .map((m) => m.userData.id)
        .sort(),
    ).toEqual(['a', 'b']);
    const faded = v.root.children[0]; // the context group
    expect(faded.children).toHaveLength(1); // c
  });

  it('while dragging, re-cuts at most every LIVE_CUT_MS and right away on release', () => {
    vi.useFakeTimers();
    const v = new SceneView(k);
    v.sync(doc([box('a'), pin('h', 0)]), []);
    const before = meshOf(v, 'a')!.geometry;

    // The hole moves during a drag: the old cut stays for now.
    v.sync(doc([box('a'), pin('h', 4)]), [], true);
    expect(meshOf(v, 'a')!.geometry).toBe(before);
    expect(v.recutPending).toBe(true);
    v.sync(doc([box('a'), pin('h', 5)]), [], true);
    vi.advanceTimersByTime(LIVE_CUT_MS);
    const recut = meshOf(v, 'a')!.geometry;
    expect(recut).not.toBe(before); // re-cut for the latest position
    expect(v.recutPending).toBe(false);

    // Release: the next normal sync cuts at once.
    v.sync(doc([box('a'), pin('h', 6)]), [], true);
    v.sync(doc([box('a'), pin('h', 6)]), []);
    expect(meshOf(v, 'a')!.geometry).not.toBe(recut);
    expect(v.recutPending).toBe(false);
  });
});

describe('MeshCache', () => {
  it('stays within its byte limit, keeping the newest', () => {
    const c = new MeshCache(300, 1);
    c.get(k, box('a'), []);
    const b = c.get(k, box('b', 1), [pin('h', 1)]);
    expect(c.size).toBe(1);
    expect(c.has(b.key)).toBe(true);
    expect(c.bytes).toBe(b.mesh.positions.byteLength + b.mesh.indices.byteLength + b.mesh.triColor.byteLength);
  });

  it('evicts the least recently used first', () => {
    const c = new MeshCache(2);
    const a = c.get(k, box('a'), []);
    const cyl = c.get(k, { ...makeShape('cylinder', [0, 0, 0], '#fff'), id: 'c' }, []);
    c.get(k, box('a'), []); // touch a
    c.get(k, { ...makeShape('sphere', [0, 0, 0], '#fff'), id: 's' }, []);
    expect(c.has(a.key)).toBe(true);
    expect(c.has(cyl.key)).toBe(false);
  });
});
