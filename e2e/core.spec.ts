import { expect, test } from '@playwright/test';
import { at, collectErrors, drag, info, openApp, pixel, tool } from './helpers';

const phone = (name: string) => name === 'celular';

test('abrir una foto, pintar, deshacer y rehacer', async ({ page }, t) => {
  const errors = collectErrors(page);
  await openApp(page);
  const before = await pixel(page, 256, 256);
  await tool(page, 'brush');
  await page.getByRole('button', { name: 'Color #ffd60a' }).click();
  await drag(page, [200, 256], [320, 256]);
  expect(await pixel(page, 256, 256)).toEqual([255, 214, 10, 255]);
  await page.screenshot({ path: `test-results/capturas/pintar-${t.project.name}.png` });
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(await pixel(page, 256, 256)).toEqual(before);
  await page.getByRole('button', { name: 'Rehacer' }).click();
  expect(await pixel(page, 256, 256)).toEqual([255, 214, 10, 255]);
  expect(errors).toEqual([]);
});

test('50 pasos se deshacen y rehacen sin perder nada', async ({ page }) => {
  await openApp(page);
  await tool(page, 'brush');
  const start = await pixel(page, 10, 10);
  for (let i = 0; i < 50; i++)
    await drag(page, [10 + i * 9, 10 + (i % 5) * 80], [14 + i * 9, 30 + (i % 5) * 80]);
  expect((await info(page)).steps).toHaveLength(50);
  const end = await pixel(page, 10, 20);
  for (let i = 0; i < 50; i++) await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(await pixel(page, 10, 10)).toEqual(start);
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeDisabled();
  for (let i = 0; i < 50; i++) await page.getByRole('button', { name: 'Rehacer' }).click();
  expect(await pixel(page, 10, 20)).toEqual(end);
});

test('máscara: el pincel oculta y muestra partes de la capa', async ({ page }, t) => {
  await openApp(page);
  if (phone(t.project.name)) await page.locator('[data-sheet="layers"]').click();
  await page.getByRole('button', { name: 'Agregar máscara' }).click();
  if (phone(t.project.name)) await page.getByRole('button', { name: 'Cerrar panel' }).click();
  const before = await pixel(page, 256, 256);
  await tool(page, 'brush');
  await drag(page, [200, 256], [320, 256]);
  expect((await pixel(page, 256, 256))[3]).toBe(0);
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click();
  await drag(page, [200, 256], [320, 256]);
  expect(await pixel(page, 256, 256)).toEqual(before);
});

test('selección: sumar, restar, invertir y borrar', async ({ page }) => {
  await openApp(page);
  await tool(page, 'select');
  await drag(page, [100, 100], [200, 200]);
  expect((await info(page)).sel).toEqual({ x: 100, y: 100, w: 100, h: 100 });
  await page.getByRole('button', { name: 'Sumar a la selección' }).click();
  await drag(page, [300, 300], [400, 400]);
  expect((await info(page)).sel).toEqual({ x: 100, y: 100, w: 300, h: 300 });
  await page.getByRole('button', { name: 'Restar de la selección' }).click();
  await drag(page, [90, 90], [210, 210]);
  expect((await info(page)).sel).toEqual({ x: 300, y: 300, w: 100, h: 100 });
  await page.getByRole('button', { name: 'Borrar lo seleccionado' }).click();
  expect((await pixel(page, 350, 350))[3]).toBe(0);
  expect((await pixel(page, 150, 150))[3]).toBe(255);
  await page.getByRole('button', { name: 'Invertir selección' }).click();
  expect((await info(page)).sel).toEqual({ x: 0, y: 0, w: 512, h: 512 });
});

test('pintar respeta la selección', async ({ page }) => {
  await openApp(page);
  await tool(page, 'select');
  await drag(page, [100, 100], [200, 200]);
  const out = await pixel(page, 230, 150);
  await tool(page, 'brush');
  await drag(page, [120, 150], [300, 150]);
  expect(await pixel(page, 150, 150)).not.toEqual(out);
  expect(await pixel(page, 230, 150)).toEqual(out);
});

test('mover lo seleccionado, escalar una capa y cancelar', async ({ page }) => {
  await openApp(page);
  const spot = await pixel(page, 150, 150);
  await tool(page, 'select');
  await drag(page, [100, 100], [200, 200]);
  await tool(page, 'move');
  await drag(page, [150, 150], [350, 330]);
  expect(await pixel(page, 350, 330)).toEqual(spot);
  expect((await pixel(page, 150, 150))[3]).toBe(0);
  expect((await info(page)).layers).toHaveLength(1);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(await pixel(page, 150, 150)).toEqual(spot);
  await page.getByRole('button', { name: 'Deseleccionar' }).click();
  await drag(page, [512, 512], [256, 256]);
  await expect(page.locator('[data-transform-info]')).toContainText('256 × 256');
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  expect((await pixel(page, 400, 400))[3]).toBe(0);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect((await pixel(page, 400, 400))[3]).toBe(255);
});

test('recortar y enderezar', async ({ page }) => {
  await openApp(page);
  await tool(page, 'crop');
  await page.getByRole('button', { name: '16:9' }).click();
  await page.getByRole('button', { name: 'Recortar', exact: true }).last().click();
  const i = await info(page);
  expect([i.width, i.height]).toEqual([512, 288]);
  await page.getByRole('slider', { name: 'Enderezar' }).fill('600');
  await page.getByRole('button', { name: 'Recortar', exact: true }).last().click();
  const j = await info(page);
  expect(j.width).toBeLessThan(500);
  // Sin esquinas vacías.
  for (const [x, y] of [
    [1, 1],
    [j.width - 2, 1],
    [1, j.height - 2],
    [j.width - 2, j.height - 2],
  ] as const)
    expect((await pixel(page, x, y))[3]).toBe(255);
});

test('el proyecto reaparece al recargar', async ({ page }) => {
  await openApp(page);
  await tool(page, 'brush');
  await page.getByRole('button', { name: 'Color #e5383b' }).click();
  await drag(page, [200, 256], [320, 256]);
  await expect(page.locator('[data-save="saved"]')).toBeVisible({ timeout: 15000 });
  await page.reload();
  await expect(page.locator('#stage')).toBeVisible();
  expect(await pixel(page, 256, 256)).toEqual([229, 56, 59, 255]);
});

test('texto: agregar, editar y mover', async ({ page }, t) => {
  await openApp(page);
  await tool(page, 'text');
  await page.getByRole('button', { name: 'Agregar texto' }).click();
  await page.locator('[data-text-input]').fill('Hola\nmundo');
  await page.screenshot({ path: `test-results/capturas/texto-${t.project.name}.png` });
  const i = await info(page);
  expect(i.layers[0]).toMatchObject({ type: 'text', name: 'Hola mundo' });
  if (phone(t.project.name)) await page.getByRole('button', { name: 'Cerrar panel' }).click();
  await drag(page, [256, 256], [256, 400]);
  await page.getByRole('button', { name: 'Eliminar texto' }).click();
  expect((await info(page)).layers).toHaveLength(1);
});

test('varita y balde', async ({ page }) => {
  await openApp(page);
  await tool(page, 'select');
  await page.getByRole('button', { name: 'Varita' }).click();
  const p = await at(page, 470, 60);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await info(page)).sel).not.toBeNull();
  await page.getByRole('button', { name: 'Deseleccionar' }).click();
  await tool(page, 'fill');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await info(page)).steps.at(-1)).toBe('Rellenar');
});
