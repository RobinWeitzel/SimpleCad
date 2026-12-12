// Handles, keypad, keyboard, measure tool and palm rejection.
import { expect, test, type Page } from '@playwright/test';
import type { Obj } from '../src/model/types';
import { box, objects, open, ready, screenOf, setObjects, view } from './helpers';

/** The app's palm window (input/router.ts). */
const PALM_FIRST_MS = 400;

test.beforeEach(async ({ page }) => {
  await open(page);
});

test('the lift handle shows and sets the height of the bottom', async ({ page }) => {
  // A cylinder lying on its side on the floor: its base centre is 10 up.
  await setObjects(page, [
    { id: 'c', kind: 'cylinder', params: { dia: 20, h: 40 }, pos: [0, -20, 10], rot: [90, 0, 0], mode: 'solid', color: '#4f86f7' },
  ]);
  await page.evaluate(() => window.simplecad.select(['c']));
  await page.locator('.handle-lift').click();
  await expect(page.locator('.keypad h3')).toHaveText('Bottom above floor');
  await expect(page.locator('.keypad .display .text')).toHaveText('0');
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  expect((await objects(page))[0].pos).toEqual([0, -20, 15]);
});

test('the keypad explains and refuses values out of range', async ({ page }) => {
  await setObjects(page, [box('b')]);
  await page.evaluate(() => window.simplecad.select(['b']));
  await page.locator('.props button.field[aria-label^="Width"]').click();
  await page.keyboard.type('0');
  await expect(page.locator('.keypad-error')).toHaveText('From 0.1 to 10000 mm');
  await expect(page.locator('.keypad .ok')).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(page.locator('.keypad')).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await objects(page))[0]).toMatchObject({ params: { w: 20 } });
});

test('Enter presses a focused toolbar button', async ({ page }) => {
  await page.focus('button[title="Measure"]');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.simplecad.toolId.value)).toBe('measure');
});

test('the measure tool cleans up after itself', async ({ page }) => {
  const [before, after] = await page.evaluate(() => {
    const a = window.simplecad;
    const cbs = (a.vp as unknown as { frameCbs: unknown[] }).frameCbs;
    const n = cbs.length;
    for (let i = 0; i < 5; i++) {
      a.toggleMeasure();
      a.toggleMeasure();
    }
    return [n, cbs.length];
  });
  expect(after).toBe(before);
});

test('the measure tool snaps to corners and centres', async ({ page }) => {
  await setObjects(page, [
    box('b'),
    { id: 's', kind: 'sphere', params: { dia: 30 }, pos: [60, 0, 0], rot: [0, 0, 0], mode: 'solid', color: '#4f86f7' },
  ]);
  await view(page, 'iso');
  await page.evaluate(() => window.simplecad.toggleMeasure());
  const cursorNear = async (p: [number, number, number], dx: number, dy: number) => {
    const [x, y] = await screenOf(page, p);
    await page.mouse.move(x + dx, y + dy);
    return page.evaluate(() => {
      const c = (window.simplecad.tool as unknown as { cursor: { toArray(): number[] } | null }).cursor;
      return c?.toArray().map((v) => Math.round(v * 100) / 100);
    });
  };
  expect(await cursorNear([10, -10, 20], -4, 3)).toEqual([10, -10, 20]); // on the face, near the corner
  expect(await cursorNear([10, -10, 20], 6, 3)).toEqual([10, -10, 20]); // just off the object
  expect(await cursorNear([60, 0, 30], 3, 3)).toEqual([60, 0, 30]); // top centre of the sphere
});

test.describe('palm rejection', () => {
  test.use({ hasTouch: true });

  const camera = (page: Page) => page.evaluate(() => window.simplecad.vp.camera.position.toArray());
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 0.5);

  test('a palm that lands just before the pen does not move the camera', async ({ page }) => {
    // Record pointer-down times as the page sees them, before the app's own
    // listeners (which stop the pen's event from going further).
    await page.addInitScript(() => {
      window.addEventListener('pointerdown', (e) => (window as unknown as { downs?: number[] }).downs?.push(e.timeStamp), true);
    });
    await page.reload();
    await ready(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const pen = (type: 'mousePressed' | 'mouseReleased') =>
      cdp.send('Input.dispatchMouseEvent', {
        type,
        x: 300,
        y: 300,
        button: 'left',
        buttons: type === 'mousePressed' ? 1 : 0,
        clickCount: 1,
        pointerType: 'pen',
      });

    /** Wait until the camera has stopped drifting (orbit inertia), however slow the machine. */
    const settle = async () => {
      let prev = await camera(page);
      await expect
        .poll(
          async () => {
            const c = await camera(page);
            const still = c.every((v, i) => Math.abs(v - prev[i]) < 0.01);
            prev = c;
            return still;
          },
          { intervals: [250] },
        )
        .toBe(true);
    };

    // A finger alone still orbits.
    const c0 = await camera(page);
    await touch('touchStart', 700, 400);
    for (let i = 1; i <= 8; i++) await touch('touchMove', 700 + i * 15, 400);
    await touch('touchEnd');
    await expect.poll(async () => near(await camera(page), c0)).toBe(false);
    await settle();
    // Stop any orbit inertia for certain (a loaded machine can stall frames,
    // so "hasn't moved for a while" doesn't prove the camera has stopped).
    await page.evaluate(() => {
      const vp = window.simplecad.vp;
      vp.restoreCamera(vp.cameraState());
    });

    // Palm down and sliding (one move is enough to start an orbit), then the pen.
    const p0 = await camera(page);
    await page.evaluate(() => {
      (window as unknown as { downs: number[] }).downs = [];
    });
    await touch('touchStart', 700, 400);
    await touch('touchMove', 760, 400);
    await pen('mousePressed');
    // The camera is put back where it was before the palm, if the pen came
    // within the palm window as the app saw it (a loaded machine can be slower).
    const [touchAt, penAt] = await page.evaluate(() => (window as unknown as { downs: number[] }).downs);
    if (penAt - touchAt < PALM_FIRST_MS) {
      await expect.poll(async () => near(await camera(page), p0)).toBe(true);
    } else {
      test
        .info()
        .annotations.push({ type: 'note', description: `pen came ${Math.round(penAt - touchAt)} ms after the palm: no restore expected` });
    }
    // Either way, the palm sliding on no longer moves the camera.
    await page.waitForTimeout(100);
    const held = await camera(page);
    for (let i = 1; i <= 6; i++) await touch('touchMove', 760 + i * 15, 400);
    await page.waitForTimeout(300);
    expect(near(await camera(page), held)).toBe(true);
    await pen('mouseReleased');
    await touch('touchEnd');
    await page.waitForTimeout(300);
    expect(near(await camera(page), held)).toBe(true);
  });
});

test('dragging a hole across a plate cuts it where it is let go', async ({ page }) => {
  const plate: Obj = {
    id: 'plate',
    kind: 'box',
    params: { w: 120, d: 60, h: 10, r: 6 },
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    mode: 'solid',
    color: '#4f86f7',
  };
  const hole: Obj = {
    id: 'hole',
    kind: 'cylinder',
    params: { dia: 12, h: 30 },
    pos: [-30, 0, -5],
    rot: [0, 0, 0],
    mode: 'hole',
    color: '#9ca3af',
  };
  await setObjects(page, [plate, hole]);
  await view(page, 'top');
  await page.evaluate(() => window.simplecad.select(['hole']));
  const [x, y] = await screenOf(page, [-30, 0, 10]);
  const [x2] = await screenOf(page, [30, 0, 10]);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(x + ((x2 - x) * i) / 20, y);
  await page.mouse.up();
  const r = await page.evaluate(() => {
    const a = window.simplecad;
    const scene = a.scene as unknown as {
      recutPending: boolean;
      nodes: Map<string, { key: string }>;
      cache: { key(o: unknown, c: unknown[]): string };
    };
    const [p, h] = a.doc.value.objects;
    return { pending: scene.recutPending, upToDate: scene.nodes.get('plate')!.key === scene.cache.key(p, [h]), x: h.pos[0], z: h.pos[2] };
  });
  expect(r.x).toBeGreaterThan(20);
  expect(r).toMatchObject({ pending: false, upToDate: true, z: -5 }); // a hole keeps its height
});

test('arrow keys move objects the way they look on screen', async ({ page }) => {
  await setObjects(page, [box('b')]);
  await page.evaluate(() => window.simplecad.select(['b']));
  await view(page, 'right'); // looking along −X: screen-right is +Y, up-arrow moves away (−X)
  await page.keyboard.press('ArrowRight');
  expect((await objects(page))[0].pos).toEqual([0, 5, 0]);
  await page.keyboard.press('ArrowUp');
  expect((await objects(page))[0].pos).toEqual([-5, 5, 0]);
  await page.keyboard.press('Shift+PageUp');
  expect((await objects(page))[0].pos).toEqual([-5, 5, 50]);
  await view(page, 'top');
  await page.keyboard.press('ArrowLeft');
  expect((await objects(page))[0].pos).toEqual([-10, 5, 50]);
});

test('holding a shape key starts placing once instead of toggling it', async ({ page }) => {
  await page.locator('canvas').hover();
  await page.keyboard.down('b');
  for (let i = 0; i < 3; i++) await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', repeat: true })));
  await page.keyboard.up('b');
  expect(await page.evaluate(() => window.simplecad.placing.value)).toBe('box');
});
