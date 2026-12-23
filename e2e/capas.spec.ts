import { expect, test } from '@playwright/test';
import { collectErrors, info, openApp, pixel } from './helpers';

test('capas: agregar, agrupar, fusionar, ordenar, combinar', async ({ page }, t) => {
  const errors = collectErrors(page);
  await openApp(page);
  if (t.project.name === 'celular') await page.locator('[data-sheet="layers"]').click();
  const panel = page.locator('[data-panel="layers"]');
  const photo = await pixel(page, 100, 300);
  await panel.getByRole('button', { name: 'Duplicar capa' }).click();
  await panel.getByRole('combobox', { name: 'Modo de fusión' }).selectOption('multiply');
  const mult = await pixel(page, 100, 300);
  for (let k = 0; k < 3; k++) expect(Math.abs(mult[k]! - (photo[k]! * photo[k]!) / 255)).toBeLessThan(2);
  await panel.getByRole('button', { name: 'Agrupar' }).click();
  expect((await info(page)).layers.map((l) => l.type)).toEqual(['group', 'raster', 'raster']);
  // Un grupo común deja pasar la fusión de sus capas.
  expect(await pixel(page, 100, 300)).toEqual(mult);
  await panel.getByRole('slider', { name: 'Opacidad de la capa' }).fill('0');
  expect(await pixel(page, 100, 300)).toEqual(photo);
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click();
  // Arrastrar la foto de abajo por encima del grupo.
  const grips = panel.getByTitle('Arrastrar para ordenar');
  const from = (await grips.nth(2).boundingBox())!;
  const to = (await grips.nth(0).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + 20, { steps: 6 });
  await page.mouse.move(to.x + 10, to.y + 5, { steps: 3 });
  await page.screenshot({ path: `test-results/capturas/capas-${t.project.name}.png` });
  await page.mouse.up();
  expect((await info(page)).layers.map((l) => l.type)).toEqual(['raster', 'group', 'raster']);
  await panel.getByRole('button', { name: 'Más acciones de la capa' }).click();
  await page.getByRole('button', { name: 'Acoplar toda la imagen' }).click();
  expect((await info(page)).layers).toHaveLength(1);
  await panel.getByRole('button', { name: /^Ocultar/ }).click();
  expect((await pixel(page, 100, 300))[3]).toBe(0);
  await panel.getByRole('button', { name: /^Mostrar/ }).click();
  await panel.getByRole('button', { name: 'Eliminar capa' }).click();
  expect((await info(page)).layers).toHaveLength(0);
  expect(errors).toEqual([]);
});
