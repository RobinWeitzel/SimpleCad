// Shell: hollowing out a shape from the properties panel.
import { expect, test } from '@playwright/test';
import { box, objects, open, setObjects, view } from './helpers';

test('a box hollowed out, closed, then made solid again', async ({ page }) => {
  await open(page);
  await setObjects(page, [box('b')]);
  await view(page, 'iso');
  await page.evaluate(() => window.simplecad.select(['b']));
  const triangles = () =>
    page.evaluate(() => {
      const m = window.simplecad.scene!.pickables()[0] as unknown as { geometry: { getAttribute(n: string): { count: number } } };
      return m.geometry.getAttribute('position').count / 3;
    });
  const solid = await triangles();
  await page.locator('.props button.field[aria-label^="Wall"]').click();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  // Shapes that can be open start open (a cup, an enclosure without its lid).
  expect((await objects(page))[0]).toMatchObject({ shell: { wall: 2, open: true } });
  expect(await triangles()).toBeGreaterThan(solid);
  await page.locator('.props label.check', { hasText: 'Open top' }).click();
  expect((await objects(page))[0]).toMatchObject({ shell: { wall: 2, open: false } });
  // 0 makes it solid again, leaving nothing behind in the file.
  await page.locator('.props button.field[aria-label^="Wall"]').click();
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  expect((await objects(page))[0]).not.toHaveProperty('shell');
  // Holes and shapes without a shell option don't offer it.
  await page.evaluate(() => window.simplecad.toggleHole());
  await expect(page.locator('.props button.field[aria-label^="Wall"]')).toHaveCount(0);
});
