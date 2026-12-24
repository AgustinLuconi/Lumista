import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { collectErrors, drag, info, openApp, pixel, section, tool } from './helpers';

const isPhone = (t: TestInfo) => t.project.name === 'celular';
const panel = async (page: Page, t: TestInfo) => {
  if (isPhone(t)) await page.locator('[data-sheet="props"]').click();
  await expect(page.locator('[data-panel="props"]')).toBeVisible();
};
const shot = (page: Page, t: TestInfo, name: string) =>
  page.screenshot({ path: `test-results/capturas/ajustes-${name}-${t.project.name}.png` });
const button = (page: Page, name: string) =>
  page.locator('[data-panel="props"]').getByRole('button', { name, exact: true });

/** Arrastra la manija de un deslizador hasta una fracción de la barra, con el mouse. */
async function slide(page: Page, name: string, to: number): Promise<void> {
  const s = page.getByRole('slider', { name, exact: true });
  await s.scrollIntoViewIfNeeded();
  const b = (await s.boundingBox())!;
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(b.x + 9 + (b.width - 18) * to, y, { steps: 10 });
  await page.mouse.up();
}
const done = async (page: Page) => {
  await page.waitForTimeout(60);
  await expect(page.locator('[data-computing="false"]')).toHaveCount(1, { timeout: 20000 });
};

test('luz y color: un arrastre es un paso, y se puede seguir ajustando al volver a abrir', async ({
  page,
}, t) => {
  const errors = collectErrors(page);
  await openApp(page);
  await panel(page, t);
  await page.waitForTimeout(400);
  await shot(page, t, 'galeria');
  const before = await pixel(page, 256, 256);
  await section(page, 'adjust');
  await button(page, 'Luz y color').click();
  expect(await pixel(page, 256, 256)).toEqual(before);
  await slide(page, 'Exposición', 0.8);
  const bright = await pixel(page, 256, 256);
  expect(bright[0]).toBeGreaterThan(before[0]!);
  expect((await info(page)).steps).toHaveLength(2);
  await slide(page, 'Temperatura', 0.9);
  expect((await info(page)).steps).toHaveLength(3);
  await shot(page, t, 'luz');
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(await pixel(page, 256, 256)).toEqual(bright);

  await expect(page.locator('[data-save="saved"]')).toBeVisible({ timeout: 15000 });
  await page.reload();
  await expect(page.locator('#stage')).toBeVisible();
  expect(await pixel(page, 256, 256)).toEqual(bright);
  await panel(page, t);
  await expect(page.locator('[data-adjust="basic"]')).toBeVisible();
  await button(page, 'Restablecer exposición').click();
  expect(await pixel(page, 256, 256)).toEqual(before);
  expect(errors).toEqual([]);
});

test('curvas: agregar, mover y sacar un punto', async ({ page }, t) => {
  await openApp(page);
  await panel(page, t);
  const before = await pixel(page, 256, 256);
  await section(page, 'adjust');
  await button(page, 'Curvas').click();
  const box = page.locator('[data-curve]');
  await expect(page.locator('[data-histogram]')).toBeVisible();
  const b = (await box.boundingBox())!;
  const mid = [b.x + b.width / 2, b.y + b.height / 2] as const;
  await page.mouse.move(...mid);
  await page.mouse.down();
  await page.mouse.move(mid[0] - 10, mid[1] - 45, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-curve-point]')).toHaveCount(3);
  expect((await info(page)).steps).toHaveLength(2);
  expect((await pixel(page, 256, 256))[0]).toBeGreaterThan(before[0]!);
  await button(page, 'Azul').click();
  await page.mouse.move(...mid);
  await page.mouse.down();
  await page.mouse.move(mid[0], mid[1] + 30, { steps: 6 });
  await page.mouse.up();
  await shot(page, t, 'curvas');
  // Arrastrar afuera lo saca.
  await page.mouse.move(mid[0], mid[1] + 30);
  await page.mouse.down();
  await page.mouse.move(mid[0], b.y - 60, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-curve-point]')).toHaveCount(2);
  await button(page, 'RGB').click();
  await page.mouse.click(mid[0] - 10, mid[1] - 45);
  await button(page, 'Quitar punto').click();
  expect(await pixel(page, 256, 256)).toEqual(before);
});

test('niveles, tono, blanco y negro e invertir', async ({ page }, t) => {
  await openApp(page);
  await panel(page, t);
  const before = await pixel(page, 256, 256);
  await section(page, 'adjust');
  await button(page, 'Niveles').click();
  await expect(page.locator('[data-histogram]')).toBeVisible();
  const h = page.getByRole('slider', { name: 'Negros', exact: true });
  const b = (await h.boundingBox())!;
  await page.mouse.move(b.x + 9, b.y + 12);
  await page.mouse.down();
  await page.mouse.move(b.x + 60, b.y + 12, { steps: 5 });
  await page.mouse.up();
  expect(Number(await h.getAttribute('aria-valuenow'))).toBeGreaterThan(20);
  expect((await info(page)).steps).toHaveLength(2);
  await shot(page, t, 'niveles');
  await button(page, 'Automático').click();
  await button(page, 'Restablecer todo').click();
  expect(await pixel(page, 256, 256)).toEqual(before);

  await button(page, 'Otro ajuste').click();
  await section(page, 'adjust');
  await button(page, 'Tono y saturación').click();
  await button(page, 'Rojos').click();
  await slide(page, 'Tono', 0.8);
  await shot(page, t, 'tono');
  expect(await pixel(page, 256, 256)).not.toEqual(before);

  await button(page, 'Otro ajuste').click();
  await section(page, 'adjust');
  await button(page, 'Blanco y negro').click();
  const [r, g, bl] = await pixel(page, 256, 256);
  expect([g, bl]).toEqual([r, r]);
  await shot(page, t, 'bn');
  await button(page, 'Otro ajuste').click();
  await section(page, 'adjust');
  await button(page, 'Invertir').click();
  expect((await pixel(page, 256, 256))[0]).toBe(255 - r!);
  expect((await info(page)).layers).toHaveLength(5);

  // Antes y después: un toque muestra sin el ajuste, otro lo devuelve; no toca el historial.
  const n = (await info(page)).steps.length;
  const hold = button(page, 'Ver sin el ajuste');
  await hold.click();
  await expect(hold).toHaveAttribute('aria-pressed', 'true');
  await hold.click();
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
  expect((await info(page)).steps).toHaveLength(n);
  await button(page, 'Eliminar ajuste').click();
  expect((await info(page)).layers).toHaveLength(4);
});

test('la selección queda como máscara del ajuste', async ({ page }, t) => {
  await openApp(page);
  await tool(page, 'select');
  await drag(page, [100, 100], [200, 200]);
  const inside = await pixel(page, 150, 150);
  const outside = await pixel(page, 300, 300);
  await panel(page, t);
  await section(page, 'adjust');
  await button(page, 'Invertir').click();
  expect((await info(page)).layers[0]).toMatchObject({ type: 'adjust', mask: true });
  expect((await pixel(page, 150, 150))[0]).toBe(255 - inside[0]!);
  expect(await pixel(page, 300, 300)).toEqual(outside);
});

test('estilos y tablas .cube', async ({ page }, t) => {
  await openApp(page);
  await panel(page, t);
  const before = await pixel(page, 256, 256);
  await section(page, 'styles');
  await page.locator('[data-preset="Siesta"]').click();
  expect((await info(page)).active).toBe('Siesta 1');
  await page.locator('[data-preset="Sepia"]').click();
  expect((await info(page)).active).toBe('Sepia');
  expect((await info(page)).layers).toHaveLength(2);
  await page.waitForTimeout(400);
  await shot(page, t, 'estilo');
  await slide(page, 'Intensidad', 0);
  expect(await pixel(page, 256, 256)).toEqual(before);

  await button(page, 'Otro ajuste').click();
  const pick = async (name: string, text: string) => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      button(page, 'LUT (.cube)').click(),
    ]);
    await chooser.setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  };
  await pick('rota.cube', 'LUT_3D_SIZE 2\n0 0 0');
  await expect(page.getByText('El archivo .cube está incompleto: faltan colores.')).toBeVisible();
  // Intercambia rojo y azul.
  await pick('cambio.cube', 'LUT_3D_SIZE 2\n0 0 0\n0 0 1\n0 1 0\n0 1 1\n1 0 0\n1 0 1\n1 1 0\n1 1 1');
  await expect.poll(async () => (await info(page)).active).toBe('cambio 1');
  expect(await pixel(page, 256, 256)).toEqual([before[2], before[1], before[0], 255]);
});

test('filtros: vista previa, cancelar, aplicar y un solo paso', async ({ page }, t) => {
  const errors = collectErrors(page);
  await openApp(page);
  await panel(page, t);
  const before = await pixel(page, 256, 256);
  await section(page, 'filters');
  await button(page, 'Pixelar').click();
  await done(page);
  expect(await pixel(page, 252, 252)).toEqual(await pixel(page, 262, 262));
  await shot(page, t, 'filtro');
  await button(page, 'Cancelar').click();
  expect(await pixel(page, 256, 256)).toEqual(before);
  expect((await info(page)).steps).toHaveLength(0);

  for (const name of ['Desenfocar', 'Enfocar', 'Reducir ruido', 'Grano']) {
    await button(page, name).click();
    await done(page);
    if (name === 'Desenfocar') await slide(page, 'Radio', 0.7);
    await done(page);
    if (name === 'Enfocar') await shot(page, t, 'enfocar');
    await button(page, 'Aplicar').click();
    await expect(page.locator('[data-adjust-gallery]')).toBeVisible();
    expect((await info(page)).steps).toEqual([name]);
    expect(await pixel(page, 256, 256)).not.toEqual(before);
    await page.getByRole('button', { name: 'Deshacer' }).click();
    expect(await pixel(page, 256, 256)).toEqual(before);
  }
  // Deshacer con el filtro abierto lo descarta.
  await section(page, 'filters');
  await button(page, 'Desenfocar').click();
  await done(page);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-adjust-gallery]')).toBeVisible();
  expect(await pixel(page, 256, 256)).toEqual(before);
  expect(errors).toEqual([]);
});

test('un filtro respeta la selección', async ({ page }, t) => {
  await openApp(page);
  await tool(page, 'select');
  await drag(page, [200, 200], [300, 300]);
  const out = await pixel(page, 320, 250);
  const inn = await pixel(page, 250, 250);
  await panel(page, t);
  await section(page, 'filters');
  await button(page, 'Pixelar').click();
  await slide(page, 'Tamaño del bloque', 0.5);
  await done(page);
  await button(page, 'Aplicar').click();
  expect(await pixel(page, 320, 250)).toEqual(out);
  expect(await pixel(page, 250, 250)).not.toEqual(inn);
  expect((await info(page)).steps.at(-1)).toBe('Pixelar');
});

test('foto grande: la vista previa es aproximada y al aplicar se hace completa, por franjas', async ({
  page,
}, t) => {
  await openApp(page);
  await page.evaluate(async () => {
    const { editor } = await import('/src/core/editor.ts' as string);
    editor.resizeImage(4000, 3000);
  });
  const corner = await pixel(page, 3990, 2990);
  await panel(page, t);
  await section(page, 'filters');
  await button(page, 'Pixelar').click();
  await done(page);
  await expect(page.getByText('La foto es grande', { exact: false })).toBeVisible();
  await slide(page, 'Tamaño del bloque', 1);
  await done(page);
  await button(page, 'Aplicar').click();
  await expect(page.locator('[data-adjust-gallery]')).toBeVisible({ timeout: 40000 });
  await expect(page.locator('[data-busy]')).toHaveCount(0);
  // Bloques de 200 px parejos, también entre franjas y en el borde.
  for (const [x, y] of [
    [1000, 1400],
    [3800, 2800],
    [400, 600],
  ] as const)
    expect(await pixel(page, x + 2, y + 2)).toEqual(await pixel(page, x + 197, y + 197));
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(await pixel(page, 3990, 2990)).toEqual(corner);
});
