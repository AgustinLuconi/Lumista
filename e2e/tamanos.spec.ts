// La interfaz se adapta a cualquier pantalla: nada cortado, tapado ni fuera de alcance.
import { expect, test, type Page } from '@playwright/test';
import { openApp, section } from './helpers';

const SIZES: [string, number, number][] = [
  ['celular-minimo', 320, 568],
  ['celular-chico', 360, 640],
  ['celular-grande', 430, 932],
  ['plegable', 673, 841],
  ['tablet', 768, 1024],
  ['tablet-grande', 1024, 1366],
  ['celular-acostado', 568, 320],
  ['celular-grande-acostado', 932, 430],
  ['tablet-acostada', 1024, 768],
  ['ventana-chica', 900, 600],
  ['notebook', 1280, 640],
  ['monitor', 1920, 1080],
  ['ultra-ancho', 2560, 1080],
];

/** Controles visibles a los que no se puede llegar: fuera de la pantalla sin nada que se deslice, o tapados. */
const unreachable = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const bad: string[] = [];
    const W = innerWidth;
    const H = innerHeight;
    if (document.documentElement.scrollWidth > W) bad.push('la página se desborda de costado');
    if (document.documentElement.scrollHeight > H + 1) bad.push('la página se desborda hacia abajo');
    // Solo las tiras se deslizan de costado; en un panel, eso es contenido que no entra.
    for (const e of Array.from(document.querySelectorAll<HTMLElement>('body *')))
      if (
        !e.closest('.strip, input, select, textarea') &&
        e.scrollWidth > e.clientWidth + 1 &&
        /auto|scroll/.test(getComputedStyle(e).overflowX)
      )
        bad.push(`no entra de ancho: ${e.className.slice(0, 60)}`);
    const modal = document.querySelector('dialog[open]');
    const root = modal ?? document;
    const els = Array.from(root.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]'));
    for (const e of els) {
      if (!e.checkVisibility({ visibilityProperty: true }) || e.matches(':disabled, [type=file]')) continue;
      const name = e.getAttribute('aria-label') ?? e.textContent?.trim() ?? e.tagName;
      e.scrollIntoView({ block: 'center', inline: 'center' });
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) {
        bad.push(`fuera: ${name}`);
        continue;
      }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !(e.contains(hit) || hit.contains(e) || hit.closest('label')?.contains(e)))
        bad.push(`tapado: ${name} por ${hit?.outerHTML.slice(0, 90)}`);
    }
    return bad;
  });

for (const [name, width, height] of SIZES)
  test(`${name} ${width}x${height}`, async ({ page }, t) => {
    test.setTimeout(60_000);
    page.setDefaultTimeout(5000);
    test.skip(
      t.project.name === (width < 821 || height < 500 ? 'escritorio' : 'celular'),
      'un tamaño por vez',
    );
    await page.setViewportSize({ width, height });
    const bad: string[] = [];
    let i = 0;
    const check = async (what: string) => {
      // Las indicaciones flotan un momento y se van solas.
      await page.evaluate(async () =>
        (await import('/src/core/store.ts' as string)).useUI.setState({ toasts: [] }),
      );
      await page.waitForTimeout(200);
      if (process.env.SHOTS)
        await page.screenshot({ path: `/tmp/sz/${name}-${String(i++).padStart(2, '0')}-${what}.png` });
      for (const b of await unreachable(page)) bad.push(`${what}: ${b}`);
      const stage = page.locator('#stage');
      const s = (await stage.count()) ? await stage.boundingBox() : null;
      if (s && (s.width < 200 || s.height < 90)) bad.push(`${what}: lienzo de ${s.width}x${s.height}`);
    };
    const btn = (n: string) => page.getByRole('button', { name: n, exact: true }).first();
    const sheet = async (id: string) => {
      const b = page.locator(`[data-sheet="${id}"]`);
      const tab = page.getByRole('tab', { name: id === 'layers' ? 'Capas' : /^(Retoque|Texto)$/ });
      if (await tab.count()) await tab.click();
      else if ((await b.isVisible()) && (await b.getAttribute('aria-pressed')) !== 'true') await b.click();
    };
    await openApp(page, null);
    await check('inicio');
    await btn('Imagen nueva').click();
    await check('nueva');
    await page.keyboard.press('Escape');
    await openPhotoHere(page);
    for (const id of ['move', 'select', 'crop', 'brush', 'clone', 'erase-object', 'fill']) {
      await page.locator(`nav [data-tool="${id}"]`).click();
      if (id === 'select') await btn('Todo').click();
      await check(id);
      if (id === 'select') await btn('Deseleccionar').click();
    }
    await page.locator('nav [data-tool="text"]').click();
    await btn('Agregar texto').click();
    await expect(page.locator('[data-text-input]')).toBeFocused();
    await page.waitForTimeout(150);
    await page.locator('[data-text-input]').blur();
    await expect(page.locator('nav')).toBeVisible();
    await check('texto');
    await sheet('layers');
    await check('capas');
    await btn('Más acciones de la capa').click();
    await check('menu-capa');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Elegir Foto/ }).click();
    await sheet('props');
    for (const id of ['styles', 'filters', 'adjust'] as const) {
      await section(page, id);
      await check(id);
    }
    await btn('Curvas').click();
    await check('curvas');
    await btn('Menú de Lumista').click();
    await check('menu');
    await btn('Tamaño de la imagen').click();
    await check('tamano');
    await page.keyboard.press('Escape');
    await btn('Exportar').click();
    await check('exportar');
    await page.keyboard.press('Escape');
    // Girar o cambiar de tamaño con la foto abierta la vuelve a encuadrar.
    await page.setViewportSize({ width: height, height: Math.max(320, width) });
    await check('girado');
    expect(await fits(page)).toBe(true);
    expect(bad).toEqual([]);
  });

async function openPhotoHere(page: Page): Promise<void> {
  const { fixture, openPhoto } = await import('./helpers');
  await openPhoto(page, fixture('retrato.jpg'));
}

/** La imagen entera entra en el lienzo. */
const fits = (page: Page): Promise<boolean> =>
  page.evaluate(async () => {
    const { view } = await import('/src/core/view.ts' as string);
    const { editor } = await import('/src/core/editor.ts' as string);
    const { vw, vh } = view.state;
    const [a, b] = view.toScreen(0, 0);
    const [c, d] = view.toScreen(editor.doc.width, editor.doc.height);
    return a >= -1 && b >= -1 && c <= vw + 1 && d <= vh + 1;
  });
