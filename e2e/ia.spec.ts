import { expect, test, type Page } from '@playwright/test';
import { at, collectErrors, drag, info, openApp, pixel, tool } from './helpers';

const px = (page: Page) => page.locator('[data-options="erase-object"]');
const erase = async (page: Page) => {
  const before = (await info(page)).steps.length;
  await px(page).getByRole('button', { name: 'Borrar', exact: true }).click();
  await expect.poll(async () => (await info(page)).steps.length, { timeout: 60_000 }).toBe(before + 1);
  await expect(page.locator('[data-busy]')).toHaveCount(0);
};
const brush = (page: Page, size: number) =>
  page.evaluate(async (s) => {
    const { setBrush } = await import('/src/tools/state.ts' as string);
    setBrush('erase-object', { size: s });
  }, size);
const stats = (page: Page) =>
  page.evaluate(async () => {
    const { inpaintStats } = await import('/src/lib/ai/inpaint.ts' as string);
    return { ...inpaintStats } as { engine: string; lastMs: number; regions: number };
  });
/** Guarda lo que se ve, para mirarlo. */
const shot = (page: Page, name: string) =>
  page
    .screenshot({ path: test.info().outputPath(`${name}.png`) })
    .then((body) => test.info().attach(name, { body, contentType: 'image/png' }));

/** Paisaje dibujado (cielo, montañas, pasto con textura) con una persona parada en el pasto. */
async function landscape(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const { editor, docFromImage } = await import('/src/core/editor.ts' as string);
    const [W, H] = [2400, 1600];
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const sky = g.createLinearGradient(0, 0, 0, 900);
    sky.addColorStop(0, '#4f8fd8');
    sky.addColorStop(1, '#cfe3f2');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#6d7890';
    g.beginPath();
    g.moveTo(0, 900);
    for (let x = 0; x <= W; x += 20) g.lineTo(x, 640 - 120 * Math.sin(x / 260) - 50 * Math.sin(x / 83));
    g.lineTo(W, 900);
    g.fill();
    g.fillStyle = '#6f8f3c';
    g.fillRect(0, 850, W, H);
    for (let i = 0; i < 60000; i++) {
      const y = 850 + rnd() * 750;
      const l = 6 + (y - 850) / 25;
      g.strokeStyle = `hsl(${75 + rnd() * 25} ${35 + rnd() * 20}% ${25 + rnd() * 25}%)`;
      g.lineWidth = 1 + l / 14;
      g.beginPath();
      const x = rnd() * W;
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * l, y - l);
      g.stroke();
    }
    // La persona: 260 × 620 px, remera roja.
    g.fillStyle = '#e0ac88';
    g.beginPath();
    g.arc(1200, 660, 55, 0, 7);
    g.fill();
    g.fillStyle = '#c81e2c';
    g.beginPath();
    g.roundRect(1110, 720, 180, 260, 50);
    g.fill();
    g.fillStyle = '#20263a';
    g.fillRect(1125, 960, 65, 290);
    g.fillRect(1210, 960, 65, 290);
    editor.open(docFromImage('Paisaje', c, W, H));
  });
  await expect(page.locator('#stage')).toBeVisible();
}

test('borra a una persona de un paisaje, en un solo paso', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  await landscape(page);
  await tool(page, 'erase-object');
  await expect(page.getByText(/La primera vez se descarga la IA \(unos \d+ MB\)/)).toBeVisible();
  await brush(page, 120);
  const button = px(page).getByRole('button', { name: 'Borrar', exact: true });
  await expect(button).toBeDisabled();
  const far = await pixel(page, 700, 1200);
  // Varios trazos se acumulan.
  await drag(page, [1200, 620], [1200, 740], [1130, 780], [1130, 960]);
  await drag(page, [1270, 780], [1270, 960]);
  await drag(page, [1200, 780], [1200, 960], [1155, 980], [1155, 1240]);
  await drag(page, [1245, 980], [1245, 1240]);
  await shot(page, 'marca');
  expect((await info(page)).steps).toEqual([]);
  await erase(page);
  await shot(page, 'resultado');
  expect((await stats(page)).engine).toBe('ia');
  expect((await info(page)).steps).toEqual(['Borrar objeto']);
  // Donde estaba la remera ahora hay montaña o pasto: nada rojo.
  for (const [x, y] of [
    [1200, 780],
    [1150, 850],
    [1250, 930],
    [1155, 1100],
  ] as const) {
    const [r, g] = await pixel(page, x, y);
    expect(r! - g!).toBeLessThan(30);
  }
  expect(await pixel(page, 700, 1200)).toEqual(far);
  await page.getByRole('button', { name: 'Deshacer' }).first().click();
  const [r, g] = await pixel(page, 1200, 850);
  expect(r! - g!).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test('retrato: borra el cohete rodeándolo, y el parche en una capa nueva', async ({ page }) => {
  await openApp(page);
  await tool(page, 'erase-object');
  await brush(page, 26);
  await drag(page, [388, 0], [366, 200], [355, 210], [360, 275], [470, 278], [468, 200], [456, 0]);
  await drag(page, [395, 10], [450, 10]);
  await shot(page, 'cohete-marca');
  await erase(page);
  await shot(page, 'cohete');
  // El tanque marrón y la nave blanca: queda el fondo gris claro.
  const [r, , b] = await pixel(page, 417, 60);
  expect(r! - b!).toBeLessThan(45);

  await px(page).getByRole('button', { name: 'Dejar el relleno en una capa nueva' }).click();
  await px(page).getByRole('button', { name: 'Mirar todas las capas' }).click();
  await brush(page, 60);
  await drag(page, [150, 370], [185, 372], [190, 400], [150, 402], [150, 375]);
  await drag(page, [168, 385], [172, 390]);
  await erase(page);
  await shot(page, 'parche');
  const d = await info(page);
  expect(d.layers).toHaveLength(2);
  expect(d.steps).toEqual(['Borrar objeto', 'Borrar objeto']);
  const [pr, , pb] = await pixel(page, 170, 385);
  expect(pr! - pb!).toBeGreaterThan(80); // naranja del traje, no violeta
});

test('la marca se deshace de a un trazo y se descarta al cambiar de herramienta', async ({ page }) => {
  await openApp(page);
  await tool(page, 'erase-object');
  const button = px(page).getByRole('button', { name: 'Borrar', exact: true });
  await drag(page, [100, 100], [200, 100]);
  await drag(page, [100, 300], [200, 300]);
  const undo = () => page.evaluate(async () => (await import('/src/core/editor.ts' as string)).editor.undo());
  await undo();
  await expect(button).toBeEnabled();
  await undo();
  await expect(button).toBeDisabled();
  await drag(page, [100, 100], [200, 100]);
  await tool(page, 'brush');
  await tool(page, 'erase-object');
  await expect(button).toBeDisabled();
  expect((await info(page)).steps).toEqual([]);
});

test('sin el modelo usa el método simple y avisa', async ({ page }) => {
  await page.route('**/migan.onnx', (r) => r.abort());
  await openApp(page);
  await tool(page, 'erase-object');
  await brush(page, 50);
  await drag(page, [320, 60], [330, 90]);
  await erase(page);
  expect((await stats(page)).engine).toBe('patchmatch');
  await expect(page.getByText(/usé un método más simple/)).toBeVisible();
  expect((await info(page)).steps).toEqual(['Borrar objeto']);
});

test('con el dedo a 360 px: "Al soltar" borra solo', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'solo en el celular');
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page);
  await tool(page, 'erase-object');
  for (const name of ['Borrar', 'Limpiar marca']) {
    const box = (await px(page).getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(40);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
  await px(page).getByRole('button', { name: 'Borrar apenas soltás' }).tap();
  await brush(page, 40);
  const p = await at(page, 415, 100);
  await page.touchscreen.tap(p.x, p.y);
  await expect.poll(async () => (await info(page)).steps, { timeout: 60_000 }).toEqual(['Borrar objeto']);
  await shot(page, 'celular');
});

test('selecciona el sujeto y sirve como marca', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  const box = await page.evaluate(async () => {
    const { selectSubject } = await import('/src/tools/select/subject.ts' as string);
    await selectSubject((s: unknown) => s);
    const { editor } = await import('/src/core/editor.ts' as string);
    const { sel } = editor.state;
    const at = (x: number, y: number) => sel.data[y * sel.w + x] as number;
    let soft = 0;
    for (const v of sel.data as Uint8Array) if (v > 12 && v < 243) soft++;
    return { face: at(225, 120), suit: at(100, 400), wall: at(330, 60), corner: at(500, 230), soft };
  });
  expect(box.face).toBeGreaterThan(240);
  expect(box.suit).toBeGreaterThan(240);
  expect(box.wall).toBeLessThan(12);
  expect(box.corner).toBeLessThan(12);
  await tool(page, 'erase-object');
  await shot(page, 'sujeto');
  await px(page).getByRole('button', { name: 'Usar selección' }).click();
  await expect(px(page).getByRole('button', { name: 'Borrar', exact: true })).toBeEnabled();
  expect(errors).toEqual([]);
});
