import { expect, type Page } from '@playwright/test';
import type { Obj } from '../src/model/types';

/** Open the app and wait until the geometry engine is ready. */
export async function open(page: Page): Promise<void> {
  await page.goto('./');
  await ready(page);
}

export async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => window.simplecad?.status.value === 'ready', null, { timeout: 30_000 });
}

export function box(id: string, x = 0, extra: Partial<Obj> = {}): Obj {
  return {
    id,
    kind: 'box',
    params: { w: 20, d: 20, h: 20, r: 0 },
    pos: [x, 0, 0],
    rot: [0, 0, 0],
    mode: 'solid',
    color: '#4f86f7',
    ...extra,
  } as Obj;
}

/** Replace the scene's objects (one undo step) and clear the selection. */
export async function setObjects(page: Page, objs: Obj[]): Promise<void> {
  await page.evaluate((objs) => {
    const a = window.simplecad;
    a.commit({ ...a.doc.value, objects: objs });
    a.select([]);
  }, objs);
}

export function objects(page: Page): Promise<Obj[]> {
  return page.evaluate(() => window.simplecad.doc.value.objects);
}

/** Page coordinates of a point given in the edited level's frame. */
export function screenOf(page: Page, p: [number, number, number]): Promise<[number, number]> {
  return page.evaluate((p) => {
    const a = window.simplecad;
    const V = a.vp.camera.position.constructor as new (x: number, y: number, z: number) => typeof a.vp.camera.position;
    const s = a.project(new V(...p));
    if (!s) throw new Error('point is behind the camera');
    const r = a.vp.canvas.getBoundingClientRect();
    return [s[0] + r.left, s[1] + r.top] as [number, number];
  }, p);
}

/** Set the view without animation and frame everything. */
export async function view(page: Page, name: 'top' | 'front' | 'right' | 'iso', ortho = false): Promise<void> {
  await page.evaluate(
    ([name, ortho]) => {
      const a = window.simplecad;
      a.vp.setOrthographic(ortho as boolean);
      a.vp.setView(name as 'top' | 'front' | 'right' | 'iso', false);
      a.fitAll(false);
    },
    [name, ortho] as const,
  );
  // Let a frame render so picking sees the new camera.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Drag with the mouse (or pen) in steps. */
export async function drag(page: Page, from: [number, number], to: [number, number], steps = 10): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
  }
  await page.mouse.up();
}

/** A tap: touchscreen on touch devices, mouse click otherwise. */
export async function tap(page: Page, x: number, y: number): Promise<void> {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

export async function expectNoErrors(errors: string[]): Promise<void> {
  expect(errors, 'page errors').toEqual([]);
}

/**
 * Low-level access to the app's browser storage (as an older or newer
 * version of the app, or damage, might leave it): run `ops` against the
 * key-value store and return what `get` ops read.
 */
export function storage(page: Page, ops: { op: 'get' | 'put' | 'delete'; key: string; value?: unknown }[]): Promise<unknown[]> {
  return page.evaluate(
    (ops) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const tx = req.result.transaction('keyval', 'readwrite');
          const store = tx.objectStore('keyval');
          const reads = ops.map((o) =>
            o.op === 'get' ? store.get(o.key) : o.op === 'put' ? store.put(o.value, o.key) : store.delete(o.key),
          );
          tx.oncomplete = () => resolve(ops.map((o, i) => (o.op === 'get' ? reads[i].result : undefined)));
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
    ops,
  );
}

/** Storage key of the open scene's document. */
export async function currentSceneKey(page: Page): Promise<string> {
  const [id] = await storage(page, [{ op: 'get', key: 'simplecad.current' }]);
  return `simplecad.scene.${id}`;
}
