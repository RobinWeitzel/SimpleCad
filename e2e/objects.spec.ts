// The object list: select, enter groups, hide/show, lock/unlock.
import { expect, test } from '@playwright/test';
import { box, drag, objects, open, screenOf, setObjects, view } from './helpers';

test.beforeEach(async ({ page }) => {
  await open(page);
  await setObjects(page, [box('a'), box('b', 40), { ...box('h', 80), mode: 'hole' }]);
  await view(page, 'iso');
  await page.locator('button[title="Objects"]').click();
});

const list = (page: import('@playwright/test').Page) => page.locator('.outliner');

test('lists the objects and selects from the list', async ({ page }) => {
  await expect(list(page).locator('.row .name')).toHaveText(['Box 1', 'Box 2', 'Box 3']);
  await expect(list(page).locator('li.hole')).toHaveCount(1);
  await list(page).locator('.row', { hasText: 'Box 2' }).click();
  expect(await page.evaluate(() => window.simplecad.selection.value)).toEqual(['b']);
  await list(page)
    .locator('.row', { hasText: 'Box 1' })
    .click({ modifiers: ['Shift'] });
  expect(await page.evaluate(() => window.simplecad.selection.value)).toEqual(['b', 'a']);
  await expect(list(page).locator('li.selected')).toHaveCount(2);
});

test('hidden objects are not shown, picked or exported; showing brings them back', async ({ page }) => {
  await page.evaluate(() => window.simplecad.select(['a']));
  await list(page).getByRole('button', { name: 'Hide Box 1' }).click();
  expect((await objects(page))[0].hidden).toBe(true);
  expect(await page.evaluate(() => window.simplecad.selection.value)).toEqual([]);
  // Not pickable where it stands.
  const [x, y] = await screenOf(page, [0, 0, 20]);
  await page.mouse.click(x, y);
  expect(await page.evaluate(() => window.simplecad.selection.value)).toEqual([]);
  // Undo brings it back; so does the eye.
  await page.keyboard.press('Control+z');
  expect((await objects(page))[0].hidden).toBeUndefined();
  await list(page).getByRole('button', { name: 'Hide Box 1' }).click();
  await list(page).getByRole('button', { name: 'Show Box 1' }).click();
  expect((await objects(page))[0]).not.toHaveProperty('hidden');
});

test('locked objects cannot be moved or deleted until unlocked', async ({ page }) => {
  await list(page).getByRole('button', { name: 'Lock Box 1' }).click();
  expect((await objects(page))[0].locked).toBe(true);
  const [x, y] = await screenOf(page, [0, 0, 20]);
  await drag(page, [x, y], [x + 120, y]);
  expect((await objects(page))[0].pos).toEqual([0, 0, 0]);
  expect(await page.evaluate(() => window.simplecad.selection.value)).toEqual(['a']);
  await expect(page.locator('.handle-lift')).toBeHidden();
  await expect(page.locator('.props .locked-note')).toContainText('Locked');
  await page.keyboard.press('Delete');
  expect((await objects(page)).map((o) => o.id)).toEqual(['a', 'b', 'h']);
  await expect(page.locator('.toast')).toHaveText('A locked object was kept');
  // Unlock from the properties panel, then it moves.
  await page.evaluate(() => window.simplecad.select(['a']));
  await page.locator('.props .locked-note button').click();
  expect((await objects(page))[0]).not.toHaveProperty('locked');
  await page.evaluate(() => window.simplecad.select([])); // so no handle sits where we grab
  await drag(page, [x, y], [x + 120, y]);
  expect((await objects(page))[0].pos[0]).not.toBe(0);
});

test('double-tapping a group in the list edits its parts', async ({ page }) => {
  await page.evaluate(() => {
    const a = window.simplecad;
    a.select(['a', 'b']);
    a.groupSelection();
  });
  await expect(list(page).locator('.row .name')).toHaveText(['Group 1', 'Box 1']);
  await list(page).locator('.row', { hasText: 'Group 1' }).dblclick();
  expect(await page.evaluate(() => window.simplecad.path.value)).toHaveLength(1);
  await expect(list(page)).toHaveClass(/in-group/);
  await expect(list(page).locator('.row .name')).toHaveText(['Box 1', 'Box 2']);
});
