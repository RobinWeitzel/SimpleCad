// Several scenes kept in the browser.
import { expect, test } from '@playwright/test';
import { box, objects, open, ready, setObjects } from './helpers';

const panel = (page: import('@playwright/test').Page) => page.locator('.scenes');
const names = (page: import('@playwright/test').Page) => page.evaluate(() => window.simplecad.scenes.value.map((s) => s.name));

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('a new scene keeps the old one; switching brings each back as it was', async ({ page }) => {
  await setObjects(page, [box('first')]);
  await expect(page.locator('.scene-name')).toHaveText('Scene 1');
  await page.locator('button[title="Menu"]').click();
  await page.locator('.menu button', { hasText: 'New scene' }).click();
  await expect(page.locator('.scene-name')).toHaveText('Scene 2');
  expect(await objects(page)).toEqual([]);
  expect(await page.evaluate(() => window.simplecad.canUndo.value)).toBe(false); // a fresh history
  await setObjects(page, [box('second'), box('third', 40)]);
  // Back to Scene 1 from the panel.
  await page.locator('.scene-name').click();
  await expect(panel(page).locator('li')).toHaveCount(2);
  await panel(page).getByRole('button', { name: 'Open Scene 1' }).click();
  await expect(panel(page)).toBeHidden();
  expect((await objects(page)).map((o) => o.id)).toEqual(['first']);
  // Both survive a reload; the open scene stays open.
  await page.waitForTimeout(600);
  await page.reload();
  await ready(page);
  await expect(page.locator('.scene-name')).toHaveText('Scene 1');
  expect((await objects(page)).map((o) => o.id)).toEqual(['first']);
  await page.evaluate(() => window.simplecad.openScene(window.simplecad.scenes.value.find((s) => s.name === 'Scene 2')!.id));
  expect((await objects(page)).map((o) => o.id)).toEqual(['second', 'third']);
});

test('rename, copy and delete scenes', async ({ page }) => {
  await setObjects(page, [box('a')]);
  await page.locator('.scene-name').click();
  // Rename.
  await panel(page).getByRole('button', { name: 'Rename Scene 1' }).click();
  await panel(page).locator('input.rename').fill('Bracket');
  await panel(page).locator('input.rename').press('Enter');
  await expect(page.locator('.scene-name')).toHaveText('Bracket');
  // Copy: a closed copy right after it, with the same objects.
  await panel(page).getByRole('button', { name: 'Copy Bracket' }).click();
  await expect.poll(() => names(page)).toEqual(['Bracket', 'Bracket copy']);
  await panel(page).getByRole('button', { name: 'Open Bracket copy' }).click();
  expect((await objects(page)).map((o) => o.kind)).toEqual(['box']);
  // Delete the open one (after confirming): the other opens.
  page.once('dialog', (d) => d.accept());
  await page.locator('.scene-name').click();
  await panel(page).getByRole('button', { name: 'Delete Bracket copy' }).click();
  await expect.poll(() => names(page)).toEqual(['Bracket']);
  await expect(page.locator('.scene-name')).toHaveText('Bracket');
  // Declining keeps it.
  page.once('dialog', (d) => d.dismiss());
  await panel(page).getByRole('button', { name: 'Delete Bracket' }).click();
  expect(await names(page)).toEqual(['Bracket']);
  // Deleting the last one leaves a fresh, empty scene.
  page.once('dialog', (d) => d.accept());
  await panel(page).getByRole('button', { name: 'Delete Bracket' }).click();
  await expect.poll(() => names(page)).toEqual(['Scene 1']);
  expect(await objects(page)).toEqual([]);
});

test('opening a file makes a new scene named after it; saving uses the scene name', async ({ page }) => {
  await setObjects(page, [box('mine')]);
  await page.evaluate(
    async (objs) => {
      const json = JSON.stringify({ format: 'simplecad', version: 1, units: 'mm', objects: objs });
      await window.simplecad.openFile(new File([json], 'Lamp base.simplecad.json'));
    },
    [box('lamp')],
  );
  await expect(page.locator('.scene-name')).toHaveText('Lamp base');
  expect((await objects(page)).map((o) => o.id)).toEqual(['lamp']);
  expect(await names(page)).toEqual(['Lamp base', 'Scene 1']);
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.simplecad.saveFile())]);
  expect(download.suggestedFilename()).toBe('Lamp base.simplecad.json');
  // The scene that was open is untouched.
  await page.evaluate(() => window.simplecad.openScene(window.simplecad.scenes.value.find((s) => s.name === 'Scene 1')!.id));
  expect((await objects(page)).map((o) => o.id)).toEqual(['mine']);
});

test('the list shows a picture of each scene', async ({ page }) => {
  await setObjects(page, [box('a')]);
  await page.locator('.scene-name').click();
  await expect(panel(page).locator('li.current .thumb img')).toBeVisible();
});

test('a failed autosave says so', async ({ page }) => {
  // The browser's storage refuses to write, as when it is full.
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await setObjects(page, [box('b')]);
  await expect(page.locator('.toast')).toContainText("Couldn't save in this browser");
});
