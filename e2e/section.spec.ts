// Section view: cut the scene with a plane to look inside.
import { expect, test } from '@playwright/test';
import type { Obj } from '../src/model/types';
import { objects, open, screenOf, setObjects, view } from './helpers';

const cup: Obj = {
  id: 'cup',
  kind: 'cylinder',
  params: { dia: 40, h: 30 },
  pos: [0, 0, 0],
  rot: [0, 0, 0],
  mode: 'solid',
  color: '#4f86f7',
  shell: { wall: 2, open: true },
};
const front: Obj = {
  id: 'front',
  kind: 'box',
  params: { w: 10, d: 10, h: 10, r: 0 },
  pos: [0, -40, 0],
  rot: [0, 0, 0],
  mode: 'solid',
  color: '#f59e0b',
};

test('cutting across Y hides and un-picks the front, and flipping keeps the other side', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await setObjects(page, [cup, front]);
  await view(page, 'iso');
  const frontAt = await screenOf(page, [0, -40, 10]);
  await page.locator('button[title="Section"]').click();
  await expect(page.locator('.section-panel')).toBeVisible();
  // Through the middle of the scene along Y, keeping the far (+Y) side.
  const s = await page.evaluate(() => window.simplecad.section.value);
  expect(s).toMatchObject({ axis: 'y', flip: false });
  // Put the plane at Y = 0 with the keypad: the front box is cut away, so a tap there picks nothing.
  await page.locator('.section-panel .chip.at').click();
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.simplecad.section.value?.at)).toBe(0);
  await page.mouse.click(...frontAt);
  expect(await page.evaluate(() => window.simplecad.selection.value)).toEqual([]);
  // Flip: now the front box is kept and can be picked.
  await page.locator('.section-panel button[aria-label="Keep the other side"]').click();
  await page.mouse.click(...frontAt);
  expect(await page.evaluate(() => window.simplecad.selection.value)).toEqual(['front']);
  // A new axis starts through the middle; the slider moves the plane.
  await page.locator('.section-panel').getByRole('button', { name: 'Z', exact: true }).click();
  expect(await page.evaluate(() => window.simplecad.section.value?.axis)).toBe('z');
  await page.locator('.section-panel input[type="range"]').fill('5');
  expect(await page.evaluate(() => window.simplecad.section.value?.at)).toBe(5);
  // Closing it brings everything back; the document never changed.
  await page.locator('.section-panel button[aria-label="Close section"]').click();
  expect(await page.evaluate(() => window.simplecad.section.value)).toBeNull();
  expect((await objects(page)).map((o) => o.id)).toEqual(['cup', 'front']);
  expect(errors).toEqual([]);
});
