// Medición con una foto de 24 MP y el procesador 4 veces más lento, parecido a un celular.
// Se corre aparte: PERF=1 npx playwright test perf
import { test } from '@playwright/test';
import { at, info, openApp, openPhoto, tool } from './helpers';

test.skip(!process.env.PERF, 'medición manual');

test('24 MP', async ({ page }, t) => {
  test.setTimeout(120_000);
  await openApp(page, null);
  // Foto sintética con textura, hecha en el momento.
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 6000;
    c.height = 4000;
    const g = c.getContext('2d')!;
    const k = g.createLinearGradient(0, 0, 6000, 4000);
    k.addColorStop(0, '#345');
    k.addColorStop(0.5, '#ca8');
    k.addColorStop(1, '#263');
    g.fillStyle = k;
    g.fillRect(0, 0, 6000, 4000);
    for (let i = 0; i < 4000; i++) {
      g.fillStyle = `hsl(${(i * 37) % 360} 40% 50% / .4)`;
      g.fillRect((i * 977) % 6000, (i * 613) % 4000, 60, 40);
    }
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]!;
  });
  const file = t.outputPath('24mp.jpg');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(file, Buffer.from(b64, 'base64'));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let t0 = Date.now();
  await openPhoto(page, file);
  console.log(t.project.name, 'abrir', Date.now() - t0, 'ms');
  await page.evaluate(() => {
    const w = window as unknown as { gaps: number[] };
    w.gaps = [];
    let last = performance.now();
    const f = (n: number) => {
      w.gaps.push(n - last);
      last = n;
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  const measure = async (name: string, fn: () => Promise<unknown>) => {
    await page.evaluate(() => ((window as unknown as { gaps: number[] }).gaps = []));
    t0 = Date.now();
    await fn();
    const g = (await page.evaluate(() => (window as unknown as { gaps: number[] }).gaps)).sort(
      (a, b) => a - b,
    );
    console.log(
      t.project.name,
      name,
      Date.now() - t0,
      'ms · cuadro medio',
      Math.round(g[g.length >> 1] ?? 0),
      '· p95',
      Math.round(g[Math.floor(g.length * 0.95)] ?? 0),
      '· peor',
      Math.round(g.at(-1) ?? 0),
    );
  };
  const line = async () => {
    const a = await at(page, 800, 800);
    const b = await at(page, 5200, 3200);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 60; i++) {
      await page.mouse.move(a.x + ((b.x - a.x) * i) / 60, a.y + ((b.y - a.y) * i) / 60);
      await page.waitForTimeout(8);
    }
    await page.mouse.up();
  };
  await tool(page, 'brush');
  await page.getByRole('slider', { name: 'Tamaño' }).fill('500');
  await measure('pincel 250 px', line);
  await measure('deshacer', () => page.getByRole('button', { name: 'Deshacer', exact: true }).click());
  await tool(page, 'hand');
  await measure('desplazar', line);
  await page.evaluate(async () => {
    const { editor } = await import('/src/core/editor.ts' as string);
    const z = { h: 20, s: 10, l: 0 };
    const o = { h: 0, s: 0, l: 0 };
    editor.addAdjustment(
      { kind: 'hsl', ranges: { all: z, reds: o, yellows: o, greens: o, cyans: o, blues: o, magentas: o } },
      'Tono',
    );
  });
  await measure('desplazar con un ajuste', line);
  await tool(page, 'move');
  console.log((await info(page)).layers.length, 'capas');
});
