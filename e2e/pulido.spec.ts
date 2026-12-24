import { expect, test } from '@playwright/test';
import { collectErrors, drag, info, openApp, pixel, section, tool } from './helpers';

const phone = (n: string) => n === 'celular';

test('con un ajuste elegido, el pincel pinta la foto y su máscara se edita aparte', async ({ page }, t) => {
  const errors = collectErrors(page);
  await openApp(page);
  const sheet = async (id: string) => {
    if (phone(t.project.name)) await page.locator(`[data-sheet="${id}"]`).click();
  };
  await section(page, 'adjust');
  await page.getByRole('button', { name: 'Invertir', exact: true }).click();
  expect((await info(page)).active).toBe('Invertir 1');
  const inverted = await pixel(page, 256, 400);
  await page.getByRole('button', { name: 'Pintar dónde se aplica' }).click();
  await expect(page.getByRole('button', { name: 'Ocultar', exact: true })).toBeVisible();
  await drag(page, [200, 400], [320, 400]);
  const normal = await pixel(page, 256, 400);
  for (let k = 0; k < 3; k++) expect(Math.abs(normal[k]! + inverted[k]! - 255)).toBeLessThan(2);
  // Volviendo a elegir el ajuste (no su máscara), se pinta la foto.
  await sheet('layers');
  await page.getByRole('button', { name: 'Elegir Invertir 1' }).click();
  if (phone(t.project.name)) await page.getByRole('button', { name: 'Cerrar panel' }).click();
  await drag(page, [200, 100], [320, 100]);
  expect((await info(page)).active).toBe('Foto');
  expect((await info(page)).steps.at(-1)).toBe('Pincel');
  expect(errors).toEqual([]);
});

test('quitar fondo deja una máscara, y se puede cancelar la espera', async ({ page }) => {
  await openApp(page);
  await tool(page, 'select');
  await page.getByRole('button', { name: 'Quitar el fondo con IA' }).click();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.locator('[data-busy]')).toHaveCount(0);
  expect((await info(page)).steps).toEqual([]);
  await page.getByRole('button', { name: 'Quitar el fondo con IA' }).click();
  await expect(page.locator('[data-busy]')).toHaveCount(0, { timeout: 40_000 });
  expect((await info(page)).layers[0]!.mask).toBe(true);
  expect((await pixel(page, 330, 40))[3]).toBeLessThan(20);
  expect((await pixel(page, 225, 130))[3]).toBe(255);
});

test('una máscara sobre otra se queda con lo que muestran las dos', async ({ page }) => {
  await openApp(page);
  await tool(page, 'select');
  await drag(page, [50, 50], [300, 300]);
  await page.getByRole('button', { name: 'Convertir en máscara' }).click();
  await drag(page, [200, 200], [450, 450]);
  await page.getByRole('button', { name: 'Convertir en máscara' }).click();
  expect((await pixel(page, 250, 250))[3]).toBe(255);
  expect((await pixel(page, 100, 100))[3]).toBe(0);
  expect((await pixel(page, 400, 400))[3]).toBe(0);
});

test('copiar y pegar sin teclado, y menú con clic derecho o dedo apretado', async ({ page }, t) => {
  await openApp(page);
  await tool(page, 'select');
  await drag(page, [100, 100], [200, 200]);
  await page.getByRole('button', { name: 'Copiar', exact: true }).click();
  await tool(page, 'move');
  await page.getByRole('button', { name: 'Pegar', exact: true }).click();
  expect((await info(page)).layers).toHaveLength(2);
  if (phone(t.project.name)) await page.locator('[data-sheet="layers"]').click();
  await page.locator('[data-layer]').first().click({ button: 'right' });
  await expect(page.getByRole('button', { name: 'Combinar con la de abajo' })).toBeVisible();
});

test('texto con contorno y sombra; vacío no deja capa', async ({ page }) => {
  await openApp(page);
  await tool(page, 'text');
  await page.getByRole('button', { name: 'Agregar texto' }).click();
  await page.getByRole('button', { name: 'Contorno' }).click();
  await page.getByRole('button', { name: 'Sombra' }).click();
  await expect(page.getByRole('slider', { name: 'Fuerza de la sombra' })).toBeVisible();
  await page.locator('[data-text-input]').fill('');
  await page.locator('[data-text-input]').blur();
  expect((await info(page)).layers).toHaveLength(1);
});

test('el valor de un deslizador se puede escribir', async ({ page }) => {
  await openApp(page);
  await tool(page, 'brush');
  const v = page.getByRole('textbox', { name: 'Tamaño: escribir el valor' });
  await v.fill('123');
  await v.press('Enter');
  await expect(v).toHaveValue('123');
  const o = page.getByRole('textbox', { name: 'Opacidad: escribir el valor' });
  await o.fill('45');
  await o.press('Enter');
  await expect(o).toHaveValue('45%');
});

test('un filtro con un ajuste elegido cambia la imagen de abajo', async ({ page }) => {
  await openApp(page);
  await section(page, 'adjust');
  await page.getByRole('button', { name: 'Curvas', exact: true }).click();
  await page.getByRole('button', { name: 'Otro ajuste' }).click();
  await section(page, 'filters');
  await page.getByRole('button', { name: 'Desenfocar', exact: true }).click();
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(page.locator('[data-busy]')).toHaveCount(0);
  expect((await info(page)).active).toBe('Foto');
  expect((await info(page)).steps.at(-1)).toBe('Desenfocar');
});

test('ver sin ajustes los oculta en pantalla sin tocar el documento', async ({ page }) => {
  await openApp(page);
  const compare = page.getByRole('button', { name: 'Ver sin ajustes', exact: true });
  await expect(compare).toHaveCount(0);
  await section(page, 'styles');
  await page.locator('[data-preset="Sepia"]').click();
  await section(page, 'adjust');
  await page.getByRole('button', { name: 'Invertir', exact: true }).click();
  const hidden = () =>
    page.evaluate(async () => (await import('/src/core/editor.ts' as string)).editor.state.skip?.size ?? 0);
  const before = await info(page);
  await compare.click();
  await expect(compare).toHaveAttribute('aria-pressed', 'true');
  expect(await hidden()).toBe(2);
  await compare.click();
  expect(await hidden()).toBe(0);
  // Tocar otra cosa también vuelve al resultado.
  await compare.click();
  await section(page, 'filters');
  expect(await hidden()).toBe(0);
  expect(await info(page)).toEqual(before);
});

test('con un texto elegido se le puede poner un estilo a la foto', async ({ page }, t) => {
  test.skip(!phone(t.project.name), 'en la compu el panel muestra el texto');
  await openApp(page);
  await tool(page, 'text');
  await page.getByRole('button', { name: 'Agregar texto' }).click();
  await expect(page.locator('[data-text-input]')).toBeFocused();
  await page.waitForTimeout(150);
  await page.locator('[data-text-input]').blur();
  await expect(page.locator('[data-sheet-open="props"]')).toHaveAttribute('aria-label', 'Texto');
  // Las barras vuelven un momento después de terminar de escribir.
  await expect(page.locator('nav [data-sheet="styles"]')).toBeVisible();
  await section(page, 'styles');
  await page.locator('[data-preset="Siesta"]').click();
  expect((await info(page)).active).toBe('Siesta 1');
});
