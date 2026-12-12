// Profile shapes and screw holes.
import { expect, test } from '@playwright/test';
import type { Obj } from '../src/model/types';
import { objects, open, screenOf, setObjects, view } from './helpers';

test('a screw hole placed on a plate sinks into it and is sized by M number', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const plate: Obj = {
    id: 'p',
    kind: 'box',
    params: { w: 40, d: 30, h: 8, r: 0 },
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    mode: 'solid',
    color: '#4f86f7',
  };
  await setObjects(page, [plate]);
  await view(page, 'iso');
  await page.locator('.library button[aria-label="Screw hole"]').click();
  await page.mouse.click(...(await screenOf(page, [0, 0, 8])));
  const [, screw] = await objects(page);
  expect(screw).toMatchObject({ kind: 'screw', mode: 'hole', params: { m: 3, h: 16 }, pos: [0, 0, 8] });
  // Labels read "M3" and the length.
  await expect(page.locator('.dim-label', { hasText: 'M3' })).toBeVisible();
  await expect(page.locator('.dim-label', { hasText: /^16$/ })).toBeVisible();
  // Typing a size: M4.
  await page.locator('.props button.field[aria-label^="Size (M)"]').click();
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  expect((await objects(page))[1]).toMatchObject({ params: { m: 4 } });
  expect(errors).toEqual([]);
});

test('profiles and slots can be placed from the library', async ({ page }) => {
  await open(page);
  const stage = (await page.locator('.stage').boundingBox())!;
  for (const label of ['Slot', 'L profile', 'U profile', 'T profile']) {
    await page.locator(`.library button[aria-label="${label}"]`).click();
    await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height / 2 + 120);
  }
  expect((await objects(page)).map((o) => [o.kind, o.mode])).toEqual([
    ['slot', 'solid'],
    ['lprofile', 'solid'],
    ['uprofile', 'solid'],
    ['tprofile', 'solid'],
  ]);
});
