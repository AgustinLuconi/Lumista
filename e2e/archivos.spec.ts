import { expect, test, type Page } from '@playwright/test';
import { initializeCanvas, readPsd } from 'ag-psd';
import { readFile, writeFile } from 'node:fs/promises';
import { collectErrors, drag, fixture, info, openApp, pixel, tool } from './helpers';

// Acá se lee sin dibujar: alcanza con poder pedir memoria para los píxeles.
initializeCanvas(
  () => {
    throw new Error('sin canvas');
  },
  (width, height) =>
    ({ width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: 'srgb' }) as ImageData,
);

const phone = (name: string) => name === 'celular';

/** Abre un archivo cualquiera desde el inicio. */
async function openAny(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Abrir un PSD o proyecto' }).click(),
  ]);
  await chooser.setFiles(file);
  await expect(page.locator('[data-busy]')).toHaveCount(0);
}

async function goHome(page: Page) {
  await page.getByRole('button', { name: 'Menú de Lumista' }).click();
  await page.getByRole('button', { name: 'Mis proyectos' }).click();
  await expect(page.locator('[data-home]')).toBeVisible();
}

async function exportAs(page: Page, format: string, before?: () => Promise<void>) {
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page
    .getByRole('group', { name: 'Formato' })
    .getByRole('button', { name: format, exact: true })
    .click();
  await before?.();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar' }).click(),
  ]);
  await expect(page.locator('[data-busy]')).toHaveCount(0);
  return { path: await dl.path(), name: dl.suggestedFilename() };
}

/** Arma sobre la foto un documento con de todo: grupo con máscara, recorte, fusión, texto y ajuste. */
const build = (page: Page) =>
  page.evaluate(async () => {
    const { editor, makeRaster } = await import('/src/core/editor.ts' as string);
    const { Bitmap } = await import('/src/core/bitmap.ts' as string);
    const box = (name: string, w: number, h: number, color: string, x: number, y: number) => {
      const b = new Bitmap([w, h]);
      b.ctx.fillStyle = color;
      b.ctx.fillRect(0, 0, w, h);
      return makeRaster(name, b, x, y);
    };
    const doc = editor.doc;
    const mask = new Bitmap([200, 200]);
    const g = mask.ctx.createLinearGradient(0, 0, 200, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    mask.ctx.fillStyle = g;
    mask.ctx.fillRect(0, 0, 200, 200);
    const text = {
      text: 'Hola\nñandú',
      font: 'Montserrat',
      size: 48,
      weight: 700,
      italic: false,
      color: '#ffcc00',
      align: 'center',
      lineHeight: 1.2,
      spacing: 0,
    };
    const base = { visible: true, opacity: 1, blend: 'source-over', locked: false, clip: false, mask: null };
    const group = {
      ...base,
      id: 'g1',
      name: 'Grupo ñ',
      type: 'group',
      open: false,
      opacity: 0.8,
      mask: { bmp: mask, x: 60, y: 50, outside: 1, enabled: true },
      children: [
        box('Rojo', 200, 180, '#e5383b', 50, 60),
        { ...box('Recorte', 300, 40, '#22aa66', 0, 100), clip: true },
        { ...box('Oculta', 40, 40, '#000', 0, 0), visible: false },
      ],
    };
    const layers = [
      ...doc.layers,
      { ...box('Multiplicar', 180, 180, '#88aaff', 300, 280), blend: 'multiply', opacity: 0.6, locked: true },
      group,
      { ...base, id: 't1', name: 'Título', type: 'text', text, cx: 256, cy: 400, angle: 0.2 },
      { ...base, id: 'a1', name: 'Negativo', type: 'adjust', adj: { kind: 'invert' }, clip: true },
    ];
    editor.commit('Prueba', { doc: { ...doc, name: 'De todo', layers } });
  });

/** Descripción de las capas (sin píxeles) y la imagen final. */
const describeDoc = async (page: Page) => {
  const r = await page.evaluate(async () => {
    const { editor } = await import('/src/core/editor.ts' as string);
    const { renderDoc } = await import('/src/core/compose.ts' as string);
    /* eslint-disable @typescript-eslint/no-explicit-any -- objetos internos de la app, sin tipos acá */
    const layer = (l: any): any => ({
      type: l.type,
      name: l.name,
      visible: l.visible,
      opacity: Math.round(l.opacity * 100),
      blend: l.blend,
      clip: l.clip,
      locked: l.locked,
      mask: l.mask && { x: l.mask.x, y: l.mask.y, w: l.mask.bmp.w, outside: l.mask.outside },
      at: l.type === 'raster' ? [l.x, l.y, l.bmp.w, l.bmp.h] : null,
      text: l.type === 'text' ? { ...l.text, angle: Math.round(l.angle * 1000), cx: Math.round(l.cx) } : null,
      adj: l.type === 'adjust' ? l.adj.kind : null,
      open: l.open,
      children: l.children?.map(layer),
    });
    const c = renderDoc(editor.doc) as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    return {
      layers: editor.doc.layers.map(layer),
      pixels: btoa(Array.from(d, (v) => String.fromCharCode(v)).join('')),
      id: editor.doc.id as string,
    };
  });
  return { ...r, pixels: Buffer.from(r.pixels, 'base64') };
};

function difference(a: Buffer, b: Buffer): { mean: number; max: number } {
  let sum = 0;
  let max = 0;
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i]! - b[i]!);
    sum += d;
    if (d > max) max = d;
  }
  return { mean: sum / a.length, max };
}

test('PSD: ida y vuelta conserva capas, grupos, máscaras, fusión, texto e imagen', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  await build(page);
  const before = await describeDoc(page);
  const { path, name } = await exportAs(page, 'PSD');
  expect(name).toBe('De todo.psd');
  await goHome(page);
  await openAny(page, { name: 'vuelta.psd', mimeType: '', buffer: await readFile(path) });
  await expect(page.locator('#stage')).toBeVisible();
  await expect(page.locator('[data-warnings]')).toHaveCount(0);
  const after = await describeDoc(page);
  expect(after.layers).toEqual(before.layers);
  const d = difference(before.pixels, after.pixels);
  expect(d.mean).toBeLessThan(0.2);
  expect(d.max).toBeLessThan(8);
  // La imagen final que lleva adentro (la que muestran otros programas) también coincide.
  const merged = readPsd(await readFile(path), {
    useImageData: true,
    skipLayerImageData: true,
    skipThumbnail: true,
  });
  expect(difference(before.pixels, Buffer.from(merged.imageData!.data)).max).toBeLessThan(3);
  expect(errors).toEqual([]);
});

test('PSD de otro programa: capas, 16 bits y CMYK', async ({ page }) => {
  await openApp(page, null);
  await openAny(page, fixture('tercero-capas.psd'));
  const i = await info(page);
  expect([i.width, i.height]).toEqual([64, 48]);
  expect(i.layers.map((l) => l.name)).toEqual(['Azul', 'Fondo']);
  expect(await pixel(page, 5, 5)).toEqual([200, 30, 30, 255]);
  expect(await pixel(page, 12, 7)).toEqual([30, 60, 200, 255]);
  await goHome(page);
  await openAny(page, fixture('tercero-16bits.psd'));
  await expect(page.locator('[data-warnings]')).toContainText('16 bits');
  await page.getByRole('button', { name: 'Entendido' }).click();
  const [r, , b] = await pixel(page, 20, 0);
  expect(r).toBeGreaterThan(245);
  expect(b).toBeLessThan(10);
  await goHome(page);
  await openAny(page, fixture('tercero-cmyk.psd'));
  await expect(page.locator('[data-warnings]')).toContainText('CMYK');
  await page.getByRole('button', { name: 'Entendido' }).click();
  const [cr, cg] = await pixel(page, 20, 15);
  expect(cg).toBeGreaterThan(cr! + 40);
});

test('proyecto .lumista: ida y vuelta, sin pisar el que ya está', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  await build(page);
  const before = await describeDoc(page);
  const { path, name } = await exportAs(page, 'Proyecto');
  expect(name).toBe('De todo.lumista');
  const file = { name: 'x.lumista', mimeType: '', buffer: await readFile(path) };
  await goHome(page);
  await openAny(page, file);
  await expect(page.locator('#stage')).toBeVisible();
  const same = await describeDoc(page);
  // Es idéntico al guardado: se abre ese mismo.
  expect(same).toEqual(before);
  // Con cambios, el archivo viejo entra como otro proyecto.
  await tool(page, 'brush');
  await drag(page, [20, 20], [60, 20]);
  await goHome(page);
  await expect(page.getByRole('button', { name: 'Abrir De todo' })).toHaveCount(1);
  await openAny(page, file);
  const other = await describeDoc(page);
  expect(other.id).not.toBe(before.id);
  expect(difference(other.pixels, before.pixels).max).toBe(0);
  await goHome(page);
  await expect(page.getByRole('button', { name: 'Abrir De todo' })).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('archivos dañados o desconocidos: aviso claro y nada a medias', async ({ page }) => {
  await openApp(page);
  await build(page);
  const psd = await readFile((await exportAs(page, 'PSD')).path);
  const lum = await readFile((await exportAs(page, 'Proyecto')).path);
  await goHome(page);
  const flipped = Buffer.from(lum);
  flipped[Math.floor(lum.length / 2)]! ^= 0xff;
  const cases: [string, Buffer, RegExp][] = [
    ['a.lumista', lum.subarray(0, lum.length / 2), /dañado/],
    ['b.lumista', flipped, /dañado/],
    ['c.lumista', Buffer.from('hola'), /dañado/],
    ['d.psd', Buffer.from('8BPS\0\x01 hola'), /dañado/],
    ['e.psd', psd.subarray(0, 4000), /dañado|nada que se pueda abrir/],
    ['f.jpg', Buffer.from('no soy una foto'), /dañada/],
    ['g.pdf', Buffer.from('%PDF-1.7'), /no se puede abrir/],
    ['h.heic', Buffer.from('\0\0\0\x18ftypheic\0\0\0\0mif1heic'), /HEIC/],
  ];
  for (const [name, buffer, text] of cases) {
    await openAny(page, { name, mimeType: '', buffer });
    await expect(page.locator('div[role=status]').getByText(text).last(), name).toBeVisible();
    await expect(page.locator('[data-home]'), name).toBeVisible();
    await page.evaluate(async () => {
      const { useUI } = await import('/src/core/store.ts' as string);
      useUI.setState({ toasts: [] });
    });
  }
});

/** Medidas y formato de un archivo, según el propio navegador. */
const decode = async (page: Page, path: string, type: string) => {
  const b = await readFile(path);
  return page.evaluate(
    async ([b64, t]) => {
      const bytes = Uint8Array.from(atob(b64!), (c) => c.charCodeAt(0));
      const i = await createImageBitmap(new Blob([bytes], { type: t }));
      const c = document.createElement('canvas');
      c.width = i.width;
      c.height = i.height;
      const g = c.getContext('2d')!;
      g.drawImage(i, 0, 0);
      return { w: i.width, h: i.height, first: [...g.getImageData(2, 2, 1, 1).data] };
    },
    [b.toString('base64'), type],
  );
};

test('exportar JPG, PNG y WebP: tamaño, fondo, calidad y nombre', async ({ page }, t) => {
  const errors = collectErrors(page);
  await openApp(page);
  // Una esquina transparente.
  await page.evaluate(async () => {
    const { editor } = await import('/src/core/editor.ts' as string);
    const { PixelEdit } = await import('/src/core/pixel-edit.ts' as string);
    void PixelEdit;
    const l = editor.doc.layers[0];
    editor.updateLayer(l.id, { x: 100 }, 'Mover');
  });
  await page.getByRole('button', { name: 'Exportar' }).click();
  await expect(page.locator('[data-bytes]')).toBeVisible();
  await page.screenshot({ path: `test-results/capturas/exportar-${t.project.name}.png` });
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();

  const jpg = await exportAs(page, 'JPG', async () => {
    await page.getByLabel('Color de fondo').fill('#00ff00');
    await page.getByRole('button', { name: '50 %' }).click();
    await page.getByLabel('Nombre del archivo').fill('foto: final');
    await expect(page.locator('[data-size]')).toHaveText('256 × 256');
    await expect(page.locator('[data-bytes]')).toBeVisible();
  });
  expect(jpg.name).toBe('foto- final.jpg');
  const j = await decode(page, jpg.path, 'image/jpeg');
  expect([j.w, j.h]).toEqual([256, 256]);
  expect(j.first[1]).toBeGreaterThan(240);
  expect(j.first[0]).toBeLessThan(12);

  const png = await exportAs(page, 'PNG', async () => {
    // Se acuerda de lo último.
    await expect(page.getByRole('button', { name: '50 %' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Original' }).click();
  });
  const p = await decode(page, png.path, 'image/png');
  expect([p.w, p.h, p.first[3]]).toEqual([512, 512, 0]);

  let guess = 0;
  const webp = await exportAs(page, 'WebP', async () => {
    await page.getByRole('button', { name: 'Otro' }).click();
    await page.getByLabel('Ancho en píxeles').fill('300');
    await page.getByRole('slider', { name: 'Calidad' }).fill('40');
    await expect(page.locator('[data-size]')).toHaveText('300 × 300');
    await page.waitForTimeout(900);
    guess = Number(await page.locator('[data-bytes]').getAttribute('data-bytes'));
  });
  const wb = await decode(page, webp.path, 'image/webp');
  expect([wb.w, wb.h, wb.first[3]]).toEqual([300, 300, 0]);
  const real = (await readFile(webp.path)).length;
  expect(Math.abs(guess - real) / real).toBeLessThan(0.05);
  expect(errors).toEqual([]);
});

test('el peso estimado de una foto grande se acerca al real', async ({ page }) => {
  await openApp(page);
  const [guess, real] = await page.evaluate(async () => {
    const { editor, docFromImage } = await import('/src/core/editor.ts' as string);
    const { takeSample, estimate, exportImage } = await import('/src/files/export.ts' as string);
    const doc = docFromImage('g', editor.doc.layers[0].bmp.canvas, 4000, 3000);
    const g = await estimate(takeSample(doc, 4000, 3000, null), 'jpg', 90);
    const b = await exportImage(doc, { format: 'jpg', quality: 90, w: 4000, h: 3000, bg: '#ffffff' });
    return [g, b.size] as [number, number];
  });
  expect(Math.abs(guess - real) / real).toBeLessThan(0.3);
});

test('el diálogo de exportar entra en 360 px', async ({ page }, t) => {
  test.skip(!phone(t.project.name));
  await page.setViewportSize({ width: 360, height: 640 });
  await openApp(page);
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.getByRole('button', { name: 'Otro' }).click();
  await expect(page.locator('[data-bytes]')).toBeVisible();
  const dialog = page.locator('dialog');
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  for (const b of await dialog.locator('[data-export] button').all())
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await page.screenshot({ path: 'test-results/capturas/exportar-360.png' });
  // Descargar está a la vista sin deslizar.
  await expect(page.getByRole('button', { name: 'Descargar' })).toBeInViewport({ ratio: 1 });
});

test('compartir manda el archivo y copiar deja un PNG', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const shared: { name: string; type: string; size: number }[] = [];
    let first = true;
    Object.assign(window, { shared });
    navigator.canShare = () => true;
    navigator.share = (d) => {
      // El primer intento llega tarde, como con una foto grande en el celular.
      if (first) {
        first = false;
        return Promise.reject(new DOMException('tarde', 'NotAllowedError'));
      }
      for (const { name, type, size } of d?.files ?? []) shared.push({ name, type, size });
      return Promise.resolve();
    };
  });
  await openApp(page);
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.screenshot({ path: `test-results/capturas/compartir-${test.info().project.name}.png` });
  await page.getByRole('button', { name: 'Compartir' }).click();
  await expect(page.locator('dialog')).toContainText('Lista para compartir');
  await page.getByRole('button', { name: 'Compartir' }).click();
  const shared = await page.evaluate(() => (window as unknown as { shared: { name: string }[] }).shared);
  expect(shared).toMatchObject([{ name: 'retrato.jpg', type: 'image/jpeg' }]);
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.getByRole('button', { name: 'Copiar imagen' }).click();
  await expect(page.locator('div[role=status]')).toContainText('Imagen copiada');
  const types = await page.evaluate(async () => (await navigator.clipboard.read())[0]!.types);
  expect(types).toEqual(['image/png']);
});

test('el selector deja elegir PSD y proyectos en Android', async ({ page }, t) => {
  await openApp(page, null);
  const accept = async (name: string) => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name }).click(),
    ]);
    return chooser.element().getAttribute('accept');
  };
  expect(await accept('Abrir un PSD o proyecto')).toBe('');
  expect(await accept('Abrir una foto')).toBe(
    phone(t.project.name) ? 'image/*' : 'image/*,.psd,.psb,.lumista',
  );
});

test('una foto sin cambios no se vuelve a escribir y se pinta mientras se guarda', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('[data-save="saved"]')).toBeVisible({ timeout: 15000 });
  await page.reload();
  await expect(page.locator('#stage')).toBeVisible();
  const written = await page.evaluate(async () => {
    const { services } = await import('/src/services/index.ts' as string);
    const { editor } = await import('/src/core/editor.ts' as string);
    const { saveNow } = await import('/src/files/autosave.ts' as string);
    const real = services.projects.save.bind(services.projects);
    const counts: number[] = [];
    services.projects.save = (p: { images: Map<string, Blob> }, ...rest: unknown[]) => {
      counts.push(p.images.size);
      return real(p, ...rest);
    };
    editor.rename('Otro nombre');
    await saveNow();
    // Un cambio en el medio del guardado queda pendiente y se guarda después.
    editor.addEmpty();
    const first = saveNow();
    editor.rename('Durante');
    await first;
    return counts;
  });
  expect(written[0]).toBe(0);
  expect(written[1]).toBe(1);
  await expect(page.locator('[data-save="saved"]')).toBeVisible({ timeout: 15000 });
  await page.reload();
  await expect(page.getByLabel('Nombre del proyecto')).toHaveValue('Durante');
  expect((await info(page)).layers).toHaveLength(2);
});

test('el mismo proyecto en dos pestañas: no se pisa, se guarda una copia', async ({ page, context }) => {
  await openApp(page);
  await expect(page.locator('[data-save="saved"]')).toBeVisible({ timeout: 15000 });
  const two = await context.newPage();
  await openApp(two, null);
  // La segunda no lo abre sola, y al abrirlo avisa.
  await two.getByRole('button', { name: 'Abrir retrato' }).click();
  await expect(two.locator('div[role=status]')).toContainText('abierto en otra pestaña');
  const rename = async (p: Page, name: string) => {
    await p.getByLabel('Nombre del proyecto').fill(name);
    await p.getByLabel('Nombre del proyecto').press('Enter');
    await expect(p.locator('[data-save="pending"]')).toBeVisible();
    await expect(p.locator('[data-save="saved"]')).toBeVisible({ timeout: 15000 });
  };
  await rename(page, 'Primera');
  await rename(two, 'Segunda');
  await expect(two.locator('div[role=status]')).toContainText('copia');
  await goHome(two);
  await expect(two.getByRole('button', { name: 'Abrir Primera' })).toBeVisible();
  await expect(two.getByRole('button', { name: 'Abrir Segunda (copia)' })).toBeVisible();
});

test('sin lugar para guardar: lo dice y no cierra sin preguntar', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('[data-save="saved"]')).toBeVisible({ timeout: 15000 });
  await page.evaluate(async () => {
    const { services } = await import('/src/services/index.ts' as string);
    services.projects.save = () => Promise.reject(new DOMException('lleno', 'QuotaExceededError'));
  });
  await page.getByLabel('Nombre del proyecto').fill('No entra');
  await page.getByLabel('Nombre del proyecto').press('Enter');
  await expect(page.locator('div[role=status]')).toContainText('No queda lugar', { timeout: 10000 });
  await page.getByRole('button', { name: 'Menú de Lumista' }).click();
  await page.getByRole('button', { name: 'Mis proyectos' }).click();
  await page.getByRole('button', { name: 'Volver al proyecto' }).click();
  await expect(page.locator('#stage')).toBeVisible();
  await page.getByRole('button', { name: 'Menú de Lumista' }).click();
  await page.getByRole('button', { name: 'Mis proyectos' }).click();
  await page.getByRole('button', { name: 'Cerrar sin guardar' }).click();
  await expect(page.locator('[data-home]')).toBeVisible();
});

test('inicio: cambiar nombre, duplicar y eliminar', async ({ page }, t) => {
  await openApp(page);
  await goHome(page);
  await page.getByRole('button', { name: 'Opciones de retrato' }).click();
  await page.getByRole('button', { name: 'Cambiar nombre' }).click();
  await page.getByLabel('Nombre del proyecto').fill('Vacaciones');
  await page.getByRole('button', { name: 'Cambiar nombre' }).click();
  await page.getByRole('button', { name: 'Opciones de Vacaciones' }).click();
  await page.getByRole('button', { name: 'Duplicar' }).click();
  await expect(page.getByRole('button', { name: 'Abrir Vacaciones (copia)' })).toBeVisible();
  await page.screenshot({ path: `test-results/capturas/inicio-${t.project.name}.png` });
  await page.getByRole('button', { name: 'Opciones de Vacaciones', exact: true }).click();
  await page.getByRole('button', { name: 'Eliminar' }).click();
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Abrir Vacaciones', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Abrir Vacaciones (copia)' }).click();
  await expect(page.getByLabel('Nombre del proyecto')).toHaveValue('Vacaciones (copia)');
  expect((await pixel(page, 10, 10))[3]).toBe(255);
});

test('guardar el PSD para revisarlo con otro programa', async ({ page }, t) => {
  test.skip(!process.env.PSD_OUT || phone(t.project.name));
  await openApp(page);
  await build(page);
  const { path } = await exportAs(page, 'PSD');
  await writeFile(`${process.env.PSD_OUT}/salida.psd`, await readFile(path));
  const png = await exportAs(page, 'PNG');
  await writeFile(`${process.env.PSD_OUT}/salida.png`, await readFile(png.path));
});
