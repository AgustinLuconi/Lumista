// Uso al azar con semilla fija: nada de lo que se toque puede romper la app ni el historial.
// Solo con MONKEY=1 (y MONKEY_SEED para otra corrida).
import { expect, test } from '@playwright/test';
import { collectErrors, info, openApp } from './helpers';

test.skip(!process.env.MONKEY, 'solo con MONKEY=1');
test('uso al azar', async ({ page }, t) => {
  test.setTimeout(110_000);
  const phone = t.project.name === 'celular';
  if (phone) await page.setViewportSize({ width: 360, height: 720 });
  let s = Number(process.env.MONKEY_SEED ?? 1) * 7919 + (phone ? 13 : 0);
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const errors = collectErrors(page);
  await openApp(page);
  const log: string[] = [];
  const SKIP =
    /Sujeto|Quitar|IA|Descargar|Exportar|Abrir|Agregar imagen|LUT|Mis proyectos|Copiar imagen|Eliminar proyecto|gotero|Borrar$/i;
  const until = Date.now() + 90_000;
  while (Date.now() < until && !errors.length) {
    if (rnd() < 0.4) {
      const b = await page.locator('#stage').boundingBox();
      if (!b || b.height < 40) continue;
      const p = () => [b.x + rnd() * b.width, b.y + rnd() * b.height] as const;
      const [x, y] = p();
      const [x2, y2] = p();
      await page.mouse.move(x, y);
      await page.mouse.down();
      if (rnd() < 0.8) await page.mouse.move(x2, y2, { steps: 4 });
      await page.mouse.up();
      log.push('arrastrar');
    } else {
      const all = page.locator('button:visible:enabled, input[type=range]:visible, select:visible');
      const n = await all.count();
      if (!n) continue;
      const el = all.nth(Math.floor(rnd() * n));
      const name = await el
        .evaluate((e) => (e.getAttribute('aria-label') ?? e.textContent ?? e.tagName).trim())
        .catch(() => '');
      if (SKIP.test(name)) continue;
      log.push(name);
      const kind = await el.evaluate((e) => e.tagName + ((e as HTMLInputElement).type ?? '')).catch(() => '');
      const o = { timeout: 700 };
      if (kind === 'INPUTrange') {
        await el.press(rnd() < 0.5 ? 'PageUp' : 'Home', o).catch(() => {});
      } else if (kind.startsWith('SELECT')) {
        const c = await el.locator('option').count();
        await el.selectOption({ index: Math.floor(rnd() * c) }, o).catch(() => {});
      } else await el.click(o).catch(() => log.push('(tapado)'));
    }
    await expect(page.locator('[data-busy]')).toHaveCount(0, { timeout: 15_000 });
    if (!(await page.locator('#stage').count())) return;
  }
  console.log(
    t.project.name,
    'acciones',
    log.length,
    '| tapados',
    log.filter((l) => l === '(tapado)').length,
  );
  console.log(
    log
      .map((l, i) => (log[i + 1] === '(tapado)' ? l : ''))
      .filter(Boolean)
      .slice(0, 25)
      .join(' | '),
  );
  if (errors.length) console.log('ERROR tras:', log.slice(-15).join(' > '), errors);
  console.log(JSON.stringify(await info(page)).slice(0, 700));
  await page.screenshot({ path: `/tmp/rail/m-${t.project.name}-${process.env.MONKEY_SEED ?? 1}.png` });
  expect(errors).toEqual([]);
});
