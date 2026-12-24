import { expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export const fixture = (name: string): string =>
  fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

/** Junta errores de consola de la página para verificar que no haya ninguno. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // Las fuentes de Google pueden no estar disponibles donde corren las pruebas.
    if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load resource/.test(m.text()))
      errors.push(m.text());
  });
  return errors;
}

/** Abre la app limpia (cada prueba usa un navegador nuevo) y, si se pide, con una foto. */
export async function openApp(page: Page, photo: string | null = 'retrato.jpg'): Promise<void> {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto('./');
  await expect(page.locator('[data-ready]')).toBeVisible();
  if (photo) await openPhoto(page, fixture(photo));
}

export async function openPhoto(page: Page, path: string): Promise<void> {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Abrir una foto' }).click(),
  ]);
  await chooser.setFiles(path);
  await expect(page.locator('#stage')).toBeVisible();
  await expect(page.locator('[data-busy]')).toHaveCount(0);
}

/** Muestra las herramientas: en el celular parado, un panel abierto ocupa su lugar. */
export async function showTools(page: Page): Promise<void> {
  const edit = page.locator('nav [data-sheet="edit"]');
  if ((await edit.isVisible()) && (await edit.getAttribute('aria-pressed')) !== 'true') await edit.click();
}

/** Abre Estilos, Ajustes o Filtros: en la barra de abajo del celular o en las pestañas del panel. */
export async function section(page: Page, id: 'styles' | 'adjust' | 'filters'): Promise<void> {
  const nav = page.locator(`nav [data-sheet="${id === 'adjust' ? 'props' : id}"]`);
  const b = (await nav.isVisible()) ? nav : page.locator(`[data-section="${id}"]`);
  if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
}

export async function tool(page: Page, id: string): Promise<void> {
  await showTools(page);
  await page.locator(`nav [data-tool="${id}"]`).click();
  await expect(page.locator(`[data-options="${id}"]`)).toBeVisible();
}

/** Punto de la página para una coordenada del documento. */
export async function at(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator('#stage').boundingBox())!;
  const [sx, sy] = await page.evaluate(
    async ([a, b]) => (await import('/src/core/view.ts' as string)).view.toScreen(a, b) as [number, number],
    [x, y],
  );
  return { x: box.x + sx, y: box.y + sy };
}

/** Arrastra por puntos del documento con el mouse. */
export async function drag(page: Page, ...pts: [number, number][]): Promise<void> {
  const p = await Promise.all(pts.map(([x, y]) => at(page, x, y)));
  await page.mouse.move(p[0]!.x, p[0]!.y);
  await page.mouse.down();
  for (const q of p.slice(1)) await page.mouse.move(q.x, q.y, { steps: 8 });
  await page.mouse.up();
}

/** Color [r, g, b, a] de lo que se ve en un punto del documento (se calcula, no se lee de la pantalla). */
export const pixel = (page: Page, x: number, y: number): Promise<number[]> =>
  page.evaluate(
    async ([a, b]) => {
      const { renderRegion } = await import('/src/core/compose.ts' as string);
      const { editor } = await import('/src/core/editor.ts' as string);
      const c = renderRegion(editor.doc.layers, { x: a, y: b, w: 1, h: 1 }) as HTMLCanvasElement;
      return [...c.getContext('2d')!.getImageData(0, 0, 1, 1).data];
    },
    [x, y],
  );

export interface DocInfo {
  width: number;
  height: number;
  layers: { name: string; type: string; mask: boolean; visible: boolean; opacity: number; clip: boolean }[];
  sel: { x: number; y: number; w: number; h: number } | null;
  active: string | null;
  steps: string[];
}
export const info = (page: Page): Promise<DocInfo> =>
  page.evaluate(async () => {
    const { editor } = await import('/src/core/editor.ts' as string);
    const { flatten } = await import('/src/core/tree.ts' as string);
    const s = editor.state;
    return {
      width: s.doc.width,
      height: s.doc.height,
      layers: flatten(s.doc.layers).map((r: { layer: Record<string, unknown> }) => ({
        name: r.layer.name,
        type: r.layer.type,
        mask: !!r.layer.mask,
        visible: r.layer.visible,
        opacity: r.layer.opacity,
        clip: r.layer.clip,
      })),
      sel: s.sel?.bounds ?? null,
      active: editor.active()?.name ?? null,
      steps: editor.history.labels.slice(0, editor.history.position),
    } as DocInfo;
  });
