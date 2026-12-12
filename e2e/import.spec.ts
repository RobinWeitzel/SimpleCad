// Importing an STL file as an object.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Obj } from '../src/model/types';
import { objects, open, ready } from './helpers';

/** Binary STL of an axis-aligned box from `min` to `max`, optionally missing its last triangle. */
function boxSTL(min: number[], max: number[], dropLast = false): Buffer {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const v = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  // Outward-facing (counter-clockwise seen from outside).
  let tris = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
  ];
  if (dropLast) tris = tris.slice(0, -1);
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((t, i) => {
    const o = 84 + i * 50 + 12;
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) buf.writeFloatLE(v[t[j]][k], o + j * 12 + k * 4);
  });
  return buf;
}

/** Volume of a binary STL (divergence theorem). */
function stlVolume(buf: Buffer): number {
  const n = buf.readUInt32LE(80);
  let vol = 0;
  for (let t = 0; t < n; t++) {
    const o = 84 + t * 50 + 12;
    const [a, b, c] = [0, 1, 2].map((i) => [0, 1, 2].map((j) => buf.readFloatLE(o + i * 12 + j * 4)));
    vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return vol;
}

async function importViaMenu(page: import('@playwright/test').Page, name: string, data: Buffer) {
  await page.locator('button[title="Menu"]').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.menu button', { hasText: 'Import STL' }).click()]);
  await chooser.setFiles({ name, mimeType: 'model/stl', buffer: data });
}

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('an STL becomes a resizable object that holes cut, and survives saving and reloading', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A 30 × 20 × 10 block somewhere off in its own coordinates.
  await importViaMenu(page, 'Spacer.stl', boxSTL([100, 100, 40], [130, 120, 50]));
  await expect.poll(async () => (await objects(page)).length).toBe(1);
  const [o] = await objects(page);
  expect(o).toMatchObject({ kind: 'mesh', name: 'Spacer', params: { w: 30, d: 20, h: 10 } });
  expect(o.pos[2]).toBe(0); // stands on the floor
  await expect(page.locator('.toast')).toContainText('Imported Spacer (30 × 20 × 10 mm)');
  await expect(page.locator('.props strong')).toHaveText('Imported');

  // Resize with the keypad: width 60.
  await page.locator('.props button.field[aria-label^="Width"]').click();
  await page.keyboard.type('60');
  await page.keyboard.press('Enter');
  expect((await objects(page))[0]).toMatchObject({ params: { w: 60 } });

  // A hole through it, then export: the cut is in the STL.
  await page.evaluate((at) => {
    const a = window.simplecad;
    const hole = {
      id: 'h',
      kind: 'cylinder',
      params: { dia: 6, h: 30 },
      pos: [at[0], at[1], -5],
      rot: [0, 0, 0],
      mode: 'hole',
      color: '#999999',
    };
    a.commit({ ...a.doc.value, objects: [...a.doc.value.objects, hole as never] });
    a.select([]);
  }, o.pos);
  await page.locator('button[title="Menu"]').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /^STL/ }).click()]);
  const vol = stlVolume(readFileSync(await download.path()));
  expect(vol).toBeCloseTo(60 * 20 * 10 - Math.PI * 9 * 10, -1);

  // Saved files carry the mesh; after a reload it is still there.
  const [saved] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.simplecad.saveFile())]);
  const file = JSON.parse(readFileSync(await saved.path(), 'utf8')) as { assets: Record<string, unknown>; objects: Obj[] };
  expect(Object.keys(file.assets)).toHaveLength(1);
  await page.waitForTimeout(600);
  await page.reload();
  await ready(page);
  expect((await objects(page)).map((x) => x.kind)).toEqual(['mesh', 'cylinder']);
  expect(await page.evaluate(() => window.simplecad.scene!.pickables().length)).toBe(2); // drawn
  expect(errors).toEqual([]);
});

test('a model with a gap is refused with a reason; dropping an STL file imports it', async ({ page }) => {
  await importViaMenu(page, 'Broken.stl', boxSTL([0, 0, 0], [10, 10, 10], true));
  await expect(page.locator('.toast')).toContainText('not a closed solid');
  expect(await objects(page)).toEqual([]);
  // Drop onto the window.
  const data = [...boxSTL([0, 0, 0], [10, 10, 10])];
  await page.evaluate(async (bytes) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'Cube.stl', { type: 'model/stl' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, data);
  await expect.poll(async () => (await objects(page)).map((o) => o.name)).toEqual(['Cube']);
});
