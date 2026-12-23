import { expect, test, type Page } from '@playwright/test';
import { at, collectErrors, drag, info, openApp, pixel, tool } from './helpers';

/** Ajusta un pincel sin depender de la precisión del deslizador. */
const brush = (page: Page, id: string, p: Record<string, number>) =>
  page.evaluate(async ([i, v]) => (await import('/src/tools/state.ts' as string)).setBrush(i, v), [
    id,
    p,
  ] as const);

/** Píxeles [r, g, b, a…] de lo que se ve en una zona. */
const region = (page: Page, x: number, y: number, w: number, h: number): Promise<number[]> =>
  page.evaluate(
    async (r) => {
      const { renderRegion } = await import('/src/core/compose.ts' as string);
      const { editor } = await import('/src/core/editor.ts' as string);
      const c = renderRegion(editor.doc.layers, r) as HTMLCanvasElement;
      return [...c.getContext('2d')!.getImageData(0, 0, r.w, r.h).data];
    },
    { x, y, w, h },
  );

/** Guarda una zona ampliada, para mirar el resultado de cerca. */
async function crop(page: Page, name: string, r: { x: number; y: number; w: number; h: number }, k = 6) {
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const url = await page.evaluate(
    async ({ r, k }) => {
      const { renderRegion } = await import('/src/core/compose.ts' as string);
      const { editor } = await import('/src/core/editor.ts' as string);
      const c = document.createElement('canvas');
      c.width = r.w * k;
      c.height = r.h * k;
      const g = c.getContext('2d')!;
      g.imageSmoothingEnabled = false;
      g.drawImage(renderRegion(editor.doc.layers, r) as HTMLCanvasElement, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    },
    { r, k },
  );
  mkdirSync('test-results/capturas', { recursive: true });
  writeFileSync(`test-results/capturas/${name}.png`, Buffer.from(url.split(',')[1]!, 'base64'));
}

async function tap(page: Page, x: number, y: number, alt = false) {
  const p = await at(page, x, y);
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.click(p.x, p.y);
  if (alt) await page.keyboard.up('Alt');
}

const diff = (a: number[], b: number[]) => {
  let sum = 0;
  let max = 0;
  a.forEach((v, i) => {
    sum += Math.abs(v - b[i]!);
    max = Math.max(max, Math.abs(v - b[i]!));
  });
  return { mean: sum / a.length, max };
};

const FACE = { x: 165, y: 70, w: 120, h: 120 };
const CHEEK = { x: 241, y: 117, w: 18, h: 18 };

test('corrector automático: una mancha en la mejilla desaparece', async ({ page }, t) => {
  const errors = collectErrors(page);
  await openApp(page);
  const skin = await region(page, CHEEK.x, CHEEK.y, CHEEK.w, CHEEK.h);
  await crop(page, `retoque-original-${t.project.name}`, FACE);
  await tool(page, 'brush');
  await brush(page, 'brush', { size: 7, hardness: 0.6 });
  await page.getByRole('button', { name: 'Color #111111' }).click();
  await tap(page, 250, 126);
  const spotted = await region(page, 0, 0, 512, 512);
  expect(diff(await region(page, CHEEK.x, CHEEK.y, CHEEK.w, CHEEK.h), skin).max).toBeGreaterThan(100);
  await crop(page, `retoque-mancha-${t.project.name}`, FACE);
  await tool(page, 'heal');
  await brush(page, 'heal', { size: 13 });
  // Mientras se pinta se ve un velo y no se guarda nada.
  const p = await at(page, 250, 126);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 1, p.y);
  await page.waitForTimeout(60);
  expect((await pixel(page, 253, 129))[2]).toBeGreaterThan(150);
  await page.screenshot({ path: `test-results/capturas/retoque-velo-${t.project.name}.png` });
  await page.mouse.up();
  await crop(page, `retoque-corregida-${t.project.name}`, FACE);
  await page.screenshot({ path: `test-results/capturas/retoque-heal-${t.project.name}.png` });
  const healed = await region(page, CHEEK.x, CHEEK.y, CHEEK.w, CHEEK.h);
  const d = diff(healed, skin);
  expect(d.mean).toBeLessThan(5);
  expect(d.max).toBeLessThan(45);
  expect((await info(page)).steps.at(-1)).toBe('Corrector');
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(diff(await region(page, 0, 0, 512, 512), spotted).max).toBe(0);
  expect(errors).toEqual([]);
});

test('corrector: capa nueva con "Todas las capas" y respeta la selección', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => (await import('/src/core/editor.ts' as string)).editor.addEmpty());
  await tool(page, 'heal');
  await brush(page, 'heal', { size: 30, hardness: 1 });
  // Sin la opción, en una capa vacía avisa en vez de no hacer nada.
  await tap(page, 330, 100);
  await expect(page.getByText('Esta capa está vacía ahí')).toBeVisible();
  await page.getByRole('button', { name: 'Todas las capas' }).click();
  await tap(page, 330, 100);
  const alpha = (x: number, y: number) =>
    page.evaluate(
      async ([x, y]) => {
        const { editor } = await import('/src/core/editor.ts' as string);
        const l = editor.active();
        return l.bmp.ctx.getImageData(x! - l.x, y! - l.y, 1, 1).data[3] as number;
      },
      [x, y],
    );
  expect(await alpha(330, 100)).toBe(255);
  expect(await alpha(360, 100)).toBe(0);
  await tool(page, 'select');
  await drag(page, [300, 200], [330, 230]);
  await tool(page, 'heal');
  await tap(page, 330, 215);
  expect(await alpha(325, 215)).toBe(255);
  expect(await alpha(335, 215)).toBe(0);
});

test('corrector con origen: textura de un lado, tono del otro', async ({ page }, t) => {
  await openApp(page);
  await tool(page, 'heal');
  await page.getByRole('button', { name: 'Con origen' }).click();
  await brush(page, 'heal', { size: 26 });
  // Fondo claro copiado sobre el traje naranja: tiene que quedar naranja.
  await tap(page, 330, 60);
  await expect(page.getByText('Origen elegido')).toBeVisible();
  const before = await pixel(page, 95, 300);
  await tap(page, 95, 300);
  const after = await pixel(page, 95, 300);
  expect(diff(after, before).max).toBeLessThan(40);
  await crop(page, `retoque-origen-${t.project.name}`, { x: 45, y: 250, w: 100, h: 100 });
  expect((await info(page)).steps).toEqual(['Corrector']);
});

test('clonar copia exacto, sigue alineado y se deshace', async ({ page }, t) => {
  const errors = collectErrors(page);
  await openApp(page);
  const all = await region(page, 0, 0, 512, 512);
  await tool(page, 'clone');
  await brush(page, 'clone', { size: 40, hardness: 1 });
  await tap(page, 170, 385);
  expect((await info(page)).steps).toEqual([]);
  // El recorrido pasa por encima de su propio origen: no tiene que copiar lo recién pintado.
  await drag(page, [130, 385], [230, 385]);
  const src = await region(page, 60, 375, 200, 20);
  const px = (x: number, y: number) => all.slice((y * 512 + x) * 4, (y * 512 + x) * 4 + 4);
  for (const x of [125, 150, 180, 210, 225])
    expect(src.slice((10 * 200 + x - 60) * 4).slice(0, 4)).toEqual(px(x + 40, 385));
  await page.screenshot({ path: `test-results/capturas/retoque-clonar-${t.project.name}.png` });
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(diff(await region(page, 0, 0, 512, 512), all).max).toBe(0);
  // Alineado: otro trazo mantiene el mismo corrimiento.
  await tap(page, 330, 60);
  expect(await pixel(page, 330, 60)).toEqual(px(370, 60));
  // Botón para elegir otro origen (sin teclado).
  await page.getByRole('button', { name: 'Elegir origen' }).click();
  // Con el dedo donde se puede: el origen y el trazo salen de toques comunes.
  if (t.project.name === 'celular')
    for (const [x, y] of [
      [420, 60],
      [60, 200],
    ] as const) {
      const p = await at(page, x, y);
      await page.touchscreen.tap(p.x, p.y);
    }
  else {
    await tap(page, 420, 60);
    await tap(page, 60, 200);
  }
  expect(await pixel(page, 60, 200)).toEqual(px(420, 60));
  // Alt + clic en la compu; sin alinear, cada trazo empieza en el origen.
  await page.getByRole('button', { name: 'Alineado' }).click();
  await tap(page, 170, 385, true);
  await tap(page, 330, 160);
  await tap(page, 30, 40);
  expect(await pixel(page, 330, 160)).toEqual(px(170, 385));
  expect(await pixel(page, 30, 40)).toEqual(px(170, 385));
  expect(errors).toEqual([]);
});

test('luz: aclara, oscurece, desatura y se deshace', async ({ page }, t) => {
  await openApp(page);
  const all = await region(page, 0, 0, 512, 512);
  const lum = ([r, g, b]: number[]) => 0.299 * r! + 0.587 * g! + 0.114 * b!;
  const start = await pixel(page, 100, 300);
  await tool(page, 'light');
  await brush(page, 'light', { size: 80 });
  await drag(page, [90, 300], [110, 300]);
  const lighter = await pixel(page, 100, 300);
  expect(lum(lighter)).toBeGreaterThan(lum(start) + 8);
  expect(lighter[0]! > lighter[1]! && lighter[1]! > lighter[2]!).toBe(true);
  await page.screenshot({ path: `test-results/capturas/retoque-luz-${t.project.name}.png` });
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(diff(await region(page, 0, 0, 512, 512), all).max).toBe(0);
  await page.getByRole('button', { name: 'Oscurecer' }).click();
  await drag(page, [90, 300], [110, 300]);
  expect(lum(await pixel(page, 100, 300))).toBeLessThan(lum(start) - 8);
  await page.getByRole('button', { name: 'Desaturar' }).click();
  await brush(page, 'light', { opacity: 1, flow: 1 });
  await drag(page, [230, 385], [240, 385]);
  const [r, g, b] = await pixel(page, 235, 385);
  expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThan(4);
  expect((await info(page)).steps).toEqual(['Oscurecer', 'Desaturar']);
});

test('corrector en una foto de 24 MP: rápido, y lo grande va aparte', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const { editor, makeRaster } = await import('/src/core/editor.ts' as string);
    const { Bitmap } = await import('/src/core/bitmap.ts' as string);
    const b = Bitmap.from(editor.active().bmp.canvas, 6000, 4000);
    editor.open({ ...editor.doc, id: 'grande', width: 6000, height: 4000, layers: [makeRaster('Foto', b)] });
  });
  await tool(page, 'heal');
  const run = (x: number, y: number) =>
    page.evaluate(
      async ([x, y]) => {
        const { heal } = await import('/src/tools/retouch/index.tsx' as string);
        const p = { x, y, sx: 0, sy: 0, pressure: 1, shift: false, alt: false, ctrl: false, touch: false };
        heal.controller.down(p);
        const t = performance.now();
        heal.controller.up(p);
        return performance.now() - t;
      },
      [x, y],
    );
  await brush(page, 'heal', { size: 60 });
  await run(2400, 1000);
  const ms = await run(2300, 1040);
  console.log('60 px en 24 MP:', Math.round(ms), 'ms');
  expect(ms).toBeLessThan(600);
  expect((await info(page)).steps).toHaveLength(2);
  await brush(page, 'heal', { size: 500 });
  const t = Date.now();
  await run(3600, 900);
  await expect.poll(async () => (await info(page)).steps.length, { timeout: 20000 }).toBe(3);
  console.log('500 px en worker:', Date.now() - t, 'ms');
  await expect(page.locator('[data-busy]')).toHaveCount(0);
});
