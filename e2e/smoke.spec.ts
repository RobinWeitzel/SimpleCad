// The basic flow from the plan, through the UI only: place a box, size it
// with the keypad, put a cylinder on it, turn that into a hole and lower
// it into the box, group both, export STL and check the file.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { objects, open, screenOf, tap } from './helpers';

async function typeOnKeypad(page: Page, value: string) {
  await expect(page.locator('.keypad')).toBeVisible();
  for (const k of value) await tapLocator(page, page.locator('.keypad .keys button', { hasText: new RegExp(`^${k.replace('.', '\\.')}$`) }));
  await tapLocator(page, page.locator('.keypad .ok'));
  await expect(page.locator('.keypad')).toBeHidden();
}

async function tapLocator(page: Page, loc: ReturnType<Page['locator']>) {
  const b = await loc.boundingBox();
  if (!b) throw new Error('not visible');
  await tap(page, b.x + b.width / 2, b.y + b.height / 2);
}

/** Volume of a binary STL (divergence theorem). */
function stlVolume(buf: Buffer): { tris: number; volume: number } {
  const tris = buf.readUInt32LE(80);
  let v = 0;
  for (let t = 0; t < tris; t++) {
    const o = 84 + t * 50 + 12;
    const p = [0, 1, 2].map((i) => [0, 1, 2].map((j) => buf.readFloatLE(o + i * 12 + j * 4)));
    const [a, b, c] = p;
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return { tris, volume: v };
}

test('place, size, cut, group and export', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);

  // Place a box in the middle of the view.
  const stage = (await page.locator('.stage').boundingBox())!;
  await tapLocator(page, page.locator('.library button[aria-label="Box"]'));
  await tap(page, stage.x + stage.width / 2, stage.y + stage.height / 2);
  await expect.poll(async () => (await objects(page)).length).toBe(1);
  const boxPos = (await objects(page))[0].pos;

  // Width 40 via the properties panel and keypad.
  await tapLocator(page, page.locator('.props button.field[aria-label^="Width"]'));
  await typeOnKeypad(page, '40');
  expect((await objects(page))[0]).toMatchObject({ kind: 'box', params: { w: 40, d: 20, h: 20 } });

  // A cylinder on top of the box, 10 across.
  await tapLocator(page, page.locator('.library button[aria-label="Cylinder"]'));
  await tap(page, ...(await screenOf(page, [boxPos[0], boxPos[1], 20])));
  await expect.poll(async () => (await objects(page)).length).toBe(2);
  const cyl = (await objects(page))[1];
  expect(cyl.kind).toBe('cylinder');
  expect(cyl.pos[2]).toBeCloseTo(20);
  await tapLocator(page, page.locator('.props button.field[aria-label^="Diameter"]'));
  await typeOnKeypad(page, '10');

  // Make it a hole and lower it into the box with the lift handle's keypad.
  await tapLocator(page, page.locator('.contextbar button[aria-label="Hole"]'));
  await tapLocator(page, page.locator('.handle-lift'));
  await expect(page.locator('.keypad h3')).toHaveText('Bottom above floor');
  await typeOnKeypad(page, '0');
  expect((await objects(page))[1]).toMatchObject({ mode: 'hole', pos: [cyl.pos[0], cyl.pos[1], 0] });

  // Group the hole with the box.
  await tapLocator(page, page.locator('.contextbar button[aria-label="Select more"]'));
  await tap(page, ...(await screenOf(page, [boxPos[0] + 16, boxPos[1], 20])));
  await expect.poll(() => page.evaluate(() => window.simplecad.selection.value.length)).toBe(2);
  await tapLocator(page, page.locator('.contextbar button[aria-label="Group"]'));
  const objs = await objects(page);
  expect(objs).toHaveLength(1);
  expect(objs[0].kind).toBe('group');
  expect(await page.evaluate(() => window.simplecad.selection.value)).toEqual([objs[0].id]);

  // Export STL: a box with a round hole through it.
  await tapLocator(page, page.locator('button[title="Menu"]'));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    tapLocator(page, page.locator('.menu button', { hasText: 'STL' })),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.stl$/);
  const path = await download.path();
  const { tris, volume } = stlVolume(readFileSync(path));
  expect(tris).toBeGreaterThan(12);
  expect(volume).toBeCloseTo(40 * 20 * 20 - Math.PI * 25 * 20, -2);

  expect(errors).toEqual([]);
});
