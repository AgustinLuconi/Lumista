// Abrir archivos: como proyecto nuevo o como capa del que está abierto.
import { docFromImage, editor, MAX_AREA, MAX_SIDE } from '@/core/editor';
import { uiActions } from '@/core/store';
import { createCanvas, ctx2d, loadImage } from '@/core/util';
import { UserFacingError, userMessage } from '@/lib/ai/errors';
import { openDoc } from './autosave';

const baseName = (n: string) => n.replace(/\.[^.]+$/, '') || 'Imagen';

/** Lee una imagen respetando la orientación de la cámara. */
export async function readImage(file: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url).catch(() => {
      throw new UserFacingError('No pude abrir ese archivo. Probá con JPG, PNG o WebP.');
    });
    // Un SVG sin medidas puede venir con tamaño 0.
    const w = img.naturalWidth || 1024;
    const h = img.naturalHeight || 1024;
    const s = Math.min(1, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_AREA / (w * h)));
    const c = createCanvas(w * s, h * s);
    const g = ctx2d(c, true);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    if (s < 1) uiActions.toast(`La imagen era muy grande: se abrió a ${c.width} × ${c.height}`);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Abre archivos. Sin documento (o con `asNew`), el primero crea un proyecto; los demás entran como capas. */
export async function openFiles(files: readonly File[], asNew = !editor.hasDoc): Promise<void> {
  if (!files.length) return;
  const busy = uiActions.busy(files.length > 1 ? 'Abriendo archivos…' : 'Abriendo…');
  try {
    for (const [i, f] of files.entries()) {
      busy.update(i / files.length);
      const c = await readImage(f);
      if (asNew && i === 0) await openDoc(docFromImage(baseName(f.name), c, c.width, c.height));
      else editor.placeImage(c, baseName(f.name));
    }
  } catch (e) {
    console.error(e);
    uiActions.toast(userMessage(e, 'No pude abrir ese archivo'), 'err');
  } finally {
    busy.done();
  }
}

/** Selector de archivos del sistema. */
export function chooseFiles(opts: { asNew?: boolean; multiple?: boolean; accept?: string } = {}): void {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = opts.accept ?? 'image/*,.psd,.lumista';
  i.multiple = opts.multiple ?? false;
  i.hidden = true;
  // En el documento: algunos celulares ignoran un selector que no está en la página.
  document.body.append(i);
  i.onchange = () => {
    void openFiles([...(i.files ?? [])], opts.asNew);
    i.remove();
  };
  i.oncancel = () => i.remove();
  i.click();
}
