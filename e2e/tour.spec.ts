import { test } from '@playwright/test';
import { drag, openApp, section, tool } from './helpers';
test.skip(!process.env.TOUR, 'recorrido manual con capturas');
test('recorrido', async ({ page }, t) => {
  test.setTimeout(110_000);
  if (t.project.name === 'celular') await page.setViewportSize({ width: 360, height: 720 });
  let n = 0;
  const shot = async (name: string) => {
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `test-results/tour/${t.project.name}-${String(++n).padStart(2, '0')}-${name}.png`,
    });
  };
  const phone = t.project.name === 'celular';
  const sheet = async (id: string) => phone && (await page.locator(`[data-sheet="${id}"]`).click());
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      console.log(t.project.name, 'FALLA', name, String(e).slice(0, 200));
    }
    await shot(name);
  };
  page.setDefaultTimeout(4000);
  await openApp(page, null);
  await shot('inicio');
  await step('nueva', () => page.getByRole('button', { name: 'Imagen nueva' }).click());
  await page.keyboard.press('Escape');
  await page.reload();
  await openApp(page);
  await step('menu', () => page.getByRole('button', { name: 'Menú de Lumista' }).click());
  await page.keyboard.press('Escape');
  await tool(page, 'select');
  await step('seleccion', () => drag(page, [100, 60], [350, 300]));
  await step('borde', () => page.getByRole('button', { name: 'Ajustar el borde' }).click());
  await page.keyboard.press('Escape');
  await step('a-mascara', () => page.getByRole('button', { name: 'Convertir en máscara' }).click());
  await sheet('layers');
  await step('capas-mascara', async () => {});
  await step('menu-capa', () => page.getByRole('button', { name: 'Más acciones de la capa' }).click());
  await page.keyboard.press('Escape');
  await tool(page, 'brush');
  await step('pincel-mascara', async () => {});
  await sheet('props');
  await step('estilos', () => section(page, 'styles'));
  await step('ajustes', () => section(page, 'adjust'));
  await step('luz-color', () => page.getByRole('button', { name: 'Luz y color' }).click());
  await step('otro', () => page.getByRole('button', { name: 'Otro ajuste' }).click());
  await step('tono', () => page.getByRole('button', { name: 'Tono y saturación' }).click());
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click();
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click();
  await section(page, 'filters');
  await step('filtro', () => page.getByRole('button', { name: 'Desenfocar' }).click());
  await page.keyboard.press('Escape');
  await step('tras-filtro', async () => {});
  if (phone)
    await page
      .getByRole('button', { name: 'Cerrar panel' })
      .click()
      .catch(() => {});
  await tool(page, 'move');
  await step('escalar', () => drag(page, [512, 512], [380, 380]));
  await tool(page, 'crop');
  await step('recorte', () => page.getByRole('slider', { name: 'Enderezar' }).fill('650'));
  await tool(page, 'text');
  await step('texto', () => page.getByRole('button', { name: 'Agregar texto' }).click());
  if (phone)
    await page
      .getByRole('button', { name: 'Cerrar panel' })
      .click()
      .catch(() => {});
  if (phone) {
    await page.getByRole('button', { name: 'Cerrar panel' }).click();
    await tool(page, 'heal');
    const c = await page.context().newCDPSession(page);
    const b = (await page.locator('#stage').boundingBox())!;
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }] });
    await send('touchStart', b.x + 100, b.y + 260);
    for (let i = 0; i < 6; i++) await send('touchMove', b.x + 100 + i * 8, b.y + 260);
    await shot('lupa');
    await send('touchEnd', 0, 0);
    await step('tamano', () => page.getByRole('slider', { name: 'Tamaño' }).first().fill('400'));
    await page.setViewportSize({ width: 740, height: 340 });
    await shot('acostado');
    await page.setViewportSize({ width: 915, height: 412 });
    await shot('acostado-grande');
    await page.setViewportSize({ width: 360, height: 720 });
  }
  await step('exportar', () => page.getByRole('button', { name: 'Exportar' }).click());
  await page.keyboard.press('Escape');
  await step('ayuda', async () => {
    await page.getByRole('button', { name: 'Menú de Lumista' }).click();
    await page.getByRole('button', { name: 'Cómo se usa' }).click();
  });
  await page.keyboard.press('Escape');
  await step('proyectos', async () => {
    await page.getByRole('button', { name: 'Menú de Lumista' }).click();
    await page.getByRole('button', { name: 'Mis proyectos' }).click();
    await page.waitForTimeout(1500);
  });
});
