// Arrays: copies in a line or round a circle, with a live preview.
import { expect, test } from '@playwright/test';
import type { Obj } from '../src/model/types';
import { box, objects, open, setObjects, view } from './helpers';

const panel = (page: import('@playwright/test').Page) => page.locator('.array-panel');

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('a line array: preview while setting up, one undo step when done', async ({ page }) => {
  await setObjects(page, [box('b')]);
  await view(page, 'iso');
  await page.evaluate(() => window.simplecad.select(['b']));
  await page.locator('.contextbar button[aria-label="Array"]').click();
  await expect(panel(page)).toBeVisible();
  await expect(page.locator('.contextbar')).toBeHidden();
  // Default: 3 side by side along X (20 wide + 5 grid).
  expect((await objects(page)).map((o) => o.pos[0])).toEqual([0, 25, 50]);
  // Count 5 and spacing 30 via the keypad; direction Y.
  await panel(page).locator('button.field[aria-label^="Count"]').click();
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await panel(page).locator('button.field[aria-label^="Spacing"]').click();
  await page.keyboard.type('30');
  await page.keyboard.press('Enter');
  await panel(page).getByRole('button', { name: 'Y', exact: true }).click();
  expect((await objects(page)).map((o) => o.pos[1])).toEqual([0, 30, 60, 90, 120]);
  await expect(panel(page).locator('header small')).toHaveText('5 in total');
  await panel(page).getByRole('button', { name: 'Done' }).click();
  await expect(panel(page)).toBeHidden();
  expect(await page.evaluate(() => window.simplecad.selection.value)).toHaveLength(5);
  // One undo takes all the copies away.
  await page.keyboard.press('Control+z');
  expect((await objects(page)).map((o) => o.id)).toEqual(['b']);
});

test('a circle of holes round a plate', async ({ page }) => {
  const plate: Obj = {
    id: 'p',
    kind: 'cylinder',
    params: { dia: 80, h: 6 },
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    mode: 'solid',
    color: '#4f86f7',
  };
  const hole: Obj = { id: 'h', kind: 'screw', params: { m: 4, h: 10 }, pos: [30, 0, 6], rot: [0, 0, 0], mode: 'hole', color: '#9ca3af' };
  await setObjects(page, [plate, hole]);
  await view(page, 'top');
  await page.evaluate(() => window.simplecad.select(['h']));
  await page.locator('.contextbar button[aria-label="Array"]').click();
  await panel(page).getByRole('button', { name: 'Circle' }).click();
  await panel(page).getByRole('button', { name: 'Done' }).click();
  const holes = (await objects(page)).filter((o) => o.kind === 'screw');
  expect(holes).toHaveLength(6);
  for (const h of holes) expect(Math.hypot(h.pos[0], h.pos[1])).toBeCloseTo(30);
  expect(holes.every((h) => h.mode === 'hole')).toBe(true);
});

test('cancel (or Esc) leaves the scene as it was', async ({ page }) => {
  await setObjects(page, [box('b')]);
  await page.evaluate(() => window.simplecad.select(['b']));
  await page.locator('.contextbar button[aria-label="Array"]').click();
  expect(await objects(page)).toHaveLength(3);
  await panel(page).getByRole('button', { name: 'Cancel' }).click();
  expect((await objects(page)).map((o) => o.id)).toEqual(['b']);
  await page.locator('.contextbar button[aria-label="Array"]').click();
  await page.keyboard.press('Escape');
  expect((await objects(page)).map((o) => o.id)).toEqual(['b']);
  await expect(panel(page)).toBeHidden();
  // Nothing extra to undo: the next undo takes back setting up the scene.
  expect(await page.evaluate(() => window.simplecad.canUndo.value)).toBe(true);
});

test('a new direction gets the gap that fits it, unless a spacing was typed', async ({ page }) => {
  await setObjects(page, [box('b', 0, { params: { w: 20, d: 20, h: 40, r: 0 } } as Partial<Obj>)]);
  await page.evaluate(() => window.simplecad.select(['b']));
  await page.locator('.contextbar button[aria-label="Array"]').click();
  // 40 tall + 5 grid → 45 apart going up.
  await panel(page).getByRole('button', { name: 'Z', exact: true }).click();
  expect((await objects(page)).map((o) => o.pos[2])).toEqual([0, 45, 90]);
  // A typed spacing stays when the direction changes.
  await panel(page).locator('button.field[aria-label^="Spacing"]').click();
  await page.keyboard.type('60');
  await page.keyboard.press('Enter');
  await panel(page).getByRole('button', { name: 'X', exact: true }).click();
  expect((await objects(page)).map((o) => o.pos[0])).toEqual([0, 60, 120]);
});

test('a circle array of an object at the origin goes round a centre beside it', async ({ page }) => {
  await setObjects(page, [box('b')]);
  await page.evaluate(() => window.simplecad.select(['b']));
  await page.locator('.contextbar button[aria-label="Array"]').click();
  await panel(page).getByRole('button', { name: 'Circle' }).click();
  const spec = await page.evaluate(() => window.simplecad.arrayDraft.value);
  expect(spec).toMatchObject({ kind: 'circle', center: [-25, 0] });
  // Six boxes round it, none on top of another.
  const pos = (await objects(page)).map((o) => o.pos);
  expect(pos).toHaveLength(6);
  for (let i = 0; i < pos.length; i++)
    for (let j = i + 1; j < pos.length; j++) expect(Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1])).toBeGreaterThan(20);
});
