import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { at, collectErrors, info, openApp, pixel, tool } from './helpers';

test.skip(({ hasTouch }) => !hasTouch, 'solo con pantalla táctil');

type P = { x: number; y: number };
const send = (c: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', pts: P[]) =>
  c.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })) });
const zoom = (page: Page) =>
  page.evaluate(async () => (await import('/src/core/view.ts' as string)).view.state.z as number);

async function stroke(c: CDPSession, a: P, b: P) {
  await send(c, 'touchStart', [a]);
  for (let i = 1; i <= 8; i++)
    await send(c, 'touchMove', [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }]);
  await send(c, 'touchEnd', []);
}

test('dedos: pintar, pellizcar sin manchar, deshacer con dos toques', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  const c = await page.context().newCDPSession(page);
  await tool(page, 'brush');
  await stroke(c, await at(page, 200, 256), await at(page, 320, 256));
  await expect.poll(async () => (await info(page)).steps).toEqual(['Pincel']);
  const painted = await pixel(page, 256, 256);

  // Pellizco: cambia el zoom y no pinta nada.
  const m = await at(page, 256, 256);
  const z = await zoom(page);
  await send(c, 'touchStart', [{ x: m.x - 40, y: m.y }]);
  await send(c, 'touchStart', [
    { x: m.x - 40, y: m.y },
    { x: m.x + 40, y: m.y },
  ]);
  for (let i = 1; i <= 6; i++)
    await send(c, 'touchMove', [
      { x: m.x - 40 - i * 10, y: m.y },
      { x: m.x + 40 + i * 10, y: m.y },
    ]);
  await send(c, 'touchEnd', []);
  expect(await zoom(page)).toBeGreaterThan(z * 1.8);
  expect((await info(page)).steps).toEqual(['Pincel']);

  // Toque con dos dedos: deshacer.
  await send(c, 'touchStart', [{ x: m.x - 30, y: m.y }]);
  await send(c, 'touchStart', [
    { x: m.x - 30, y: m.y },
    { x: m.x + 30, y: m.y },
  ]);
  await send(c, 'touchEnd', []);
  await expect.poll(async () => (await info(page)).steps).toEqual([]);
  expect(await pixel(page, 256, 256)).not.toEqual(painted);
  expect(errors).toEqual([]);
});

test('atrás en el celular cierra el panel y no la app', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-sheet="layers"]').click();
  await expect(page.locator('[data-sheet-open="layers"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-sheet-open]')).toHaveCount(0);
  await expect(page.locator('#stage')).toBeVisible();
});

test('todas las herramientas entran y sus botones se pueden tocar en 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openApp(page);
  for (const id of [
    'move',
    'select',
    'crop',
    'brush',
    'eraser',
    'heal',
    'clone',
    'erase-object',
    'light',
    'fill',
    'text',
    'hand',
  ]) {
    await tool(page, id);
    const small = await page.locator(`[data-options="${id}"] button`).evaluateAll((els) =>
      els
        .map((e) => ({ t: e.getAttribute('aria-label') ?? e.textContent, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 32 || r.height < 32)
        .map(({ t }) => t),
    );
    expect(small, id).toEqual([]);
    await page.screenshot({ path: `test-results/capturas/360-${id}.png` });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  const stage = (await page.locator('#stage').boundingBox())!;
  expect(stage.height).toBeGreaterThan(400);
});
