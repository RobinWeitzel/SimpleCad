// Regression tests for bugs fixed after the v1 review.
import { expect, test } from '@playwright/test';
import { box, drag, objects, open, ready, screenOf, setObjects, view } from './helpers';

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('settings are not undone and not saved in files', async ({ page }) => {
  await setObjects(page, [box('b1')]);
  const r = await page.evaluate(() => {
    const a = window.simplecad;
    a.select(['b1']);
    a.nudge(1, 0, 0);
    a.setGrid(10); // changed after the step that is undone
    a.undo();
    return { grid: a.settings.value.grid, x: a.doc.value.objects[0].pos[0], inDoc: 'settings' in a.doc.value };
  });
  expect(r).toEqual({ grid: 10, x: 0, inDoc: false });
});

test('settings survive a reload; older autosaves hand theirs over once', async ({ page }) => {
  // An autosave from before settings moved out of the document.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const tx = req.result.transaction('keyval', 'readwrite');
          const store = tx.objectStore('keyval');
          store.delete('simplecad.settings');
          store.put({ format: 'simplecad', version: 1, objects: [], settings: { grid: 10, showHoles: false } }, 'simplecad.doc');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.simplecad.settings.value)).toEqual({ grid: 10, showHoles: false });
  await expect(page.locator('button[title="Snap 10 mm"]')).toBeVisible();
  // Now stored on their own: changing them sticks across a reload.
  await page.evaluate(() => window.simplecad.setGrid(1));
  await page.waitForTimeout(300);
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.simplecad.settings.value)).toEqual({ grid: 1, showHoles: false });
});

test('"Select more" switches off when the selection empties', async ({ page }) => {
  await setObjects(page, [box('b1')]);
  const on = await page.evaluate(() => {
    const a = window.simplecad;
    a.select(['b1']);
    a.addMode.value = true;
    a.deleteSelection();
    return a.addMode.value;
  });
  expect(on).toBe(false);
});

test('opening a file while placing keeps the opened file', async ({ page }) => {
  await setObjects(page, [box('old')]);
  await page.keyboard.press('b');
  await page.mouse.move(600, 500);
  await page.evaluate(
    async (objs) => {
      const json = JSON.stringify({ format: 'simplecad', version: 1, units: 'mm', objects: objs });
      await window.simplecad.openFile(new File([json], 'x.simplecad.json'));
    },
    [box('n1'), box('n2', 40)],
  );
  await page.mouse.move(650, 520);
  await page.mouse.move(700, 540);
  expect((await objects(page)).map((o) => o.id)).toEqual(['n1', 'n2']);
  expect(await page.evaluate(() => window.simplecad.toolId.value)).toBe('select');
});

test.describe('orthographic front view', () => {
  test.beforeEach(async ({ page }) => {
    await setObjects(page, [box('f1')]);
    await view(page, 'front', true);
  });

  test('dragging slides sideways and stays on the floor', async ({ page }) => {
    const [x, y] = await screenOf(page, [0, 0, 15]);
    await drag(page, [x, y], [x + 150, y + 30]);
    const [o] = await objects(page);
    expect(o.pos[0]).toBeGreaterThan(5);
    expect(o.pos.slice(1)).toEqual([0, 0]);
  });

  test('placing on empty space lands on the floor', async ({ page }) => {
    await page.evaluate(() => window.simplecad.startPlace('cylinder'));
    await page.mouse.click(300, 400);
    const objs = await objects(page);
    expect(objs).toHaveLength(2);
    expect(objs[1].kind).toBe('cylinder');
    expect(objs[1].pos[2]).toBe(0);
  });

  test('double-tap enters a group', async ({ page }) => {
    await setObjects(page, [box('a'), box('b', 40)]);
    const gid = await page.evaluate(() => {
      const a = window.simplecad;
      a.selectAll();
      a.groupSelection();
      a.select([]);
      return a.doc.value.objects[0].id;
    });
    const g = (await objects(page))[0];
    if (g.kind !== 'group') throw new Error('not a group');
    const c = g.children[0].pos;
    const [x, y] = await screenOf(page, [g.pos[0] + c[0], g.pos[1] + c[1], g.pos[2] + c[2] + 10]);
    await page.mouse.click(x, y);
    await page.mouse.click(x, y);
    expect(await page.evaluate(() => window.simplecad.path.value)).toEqual([gid]);
  });
});

test('dragging in the 3D view still slides over the floor', async ({ page }) => {
  await setObjects(page, [box('p1')]);
  await view(page, 'iso');
  const [x, y] = await screenOf(page, [0, 0, 15]);
  await drag(page, [x, y], [x + 100, y]);
  const [o] = await objects(page);
  expect(o.pos[0]).not.toBe(0);
  expect(o.pos[2]).toBe(0);
});

test('a damaged file loads what it can, and the app still starts after a reload', async ({ page }) => {
  await page.evaluate(async () => {
    const json = JSON.stringify({ format: 'simplecad', version: 1, objects: [{ kind: 'nope' }, { kind: 'box', pos: [5, 'x'] }] });
    await window.simplecad.openFile(new File([json], 'bad.json'));
  });
  expect((await objects(page)).map((o) => o.kind)).toEqual(['box']);
  await expect(page.locator('.toast')).toHaveText('1 object could not be read and was left out');
  await page.waitForTimeout(800); // autosave debounce
  await page.reload();
  await ready(page);
  expect((await objects(page)).map((o) => o.kind)).toEqual(['box']);
});

test('a corrupt autosave still loads', async ({ page }) => {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const tx = req.result.transaction('keyval', 'readwrite');
          tx.objectStore('keyval').put(
            { format: 'simplecad', version: 1, objects: [{ kind: 'zzz' }, { kind: 'group', children: 3 }, { kind: 'sphere' }] },
            'simplecad.doc',
          );
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
  await page.reload();
  await ready(page);
  expect((await objects(page)).map((o) => o.kind)).toEqual(['sphere']);
});

test('work saved by a newer version is never overwritten, and newer files are explained', async ({ page }) => {
  const future = { format: 'simplecad', version: 99, objects: [{ kind: 'hyperbox' }] };
  const idb = (op: 'put' | 'get', value?: unknown) =>
    page.evaluate(
      ([op, value]) =>
        new Promise<unknown>((resolve, reject) => {
          const req = indexedDB.open('keyval-store');
          req.onsuccess = () => {
            const tx = req.result.transaction('keyval', 'readwrite');
            const store = tx.objectStore('keyval');
            const r = op === 'put' ? store.put(value, 'simplecad.doc') : store.get('simplecad.doc');
            tx.oncomplete = () => resolve(r.result);
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        }),
      [op, value] as const,
    );
  await idb('put', future);
  await page.reload();
  await ready(page);
  await expect(page.locator('.toast')).toContainText('saved by a newer version');
  await setObjects(page, [box('b')]); // an edit, which would normally be autosaved
  await page.waitForTimeout(800);
  expect(await idb('get')).toEqual(future);

  await page.evaluate(async (f) => {
    await window.simplecad.openFile(new File([JSON.stringify(f)], 'future.simplecad.json'));
  }, future);
  await expect(page.locator('.toast')).toContainText('from a newer version');
});
