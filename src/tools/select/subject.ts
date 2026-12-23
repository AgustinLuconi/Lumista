// Sujeto con IA (U²-Net, corre en el navegador): seleccionarlo o quitarle el fondo.
import { renderDoc, renderRegion } from '@/core/compose';
import { editor } from '@/core/editor';
import { imageBelow } from '@/core/pixel-edit';
import { combine, fromCanvas, type Selection } from '@/core/selection';
import { uiActions } from '@/core/store';
import * as tree from '@/core/tree';
import { isAbort, userMessage } from '@/lib/ai/errors';
import { services } from '@/services';

async function findSubject(image: () => HTMLCanvasElement): Promise<Selection | null> {
  const { doc } = editor;
  const stop = new AbortController();
  const busy = uiActions.busy(
    services.ai.isSegmentationReady()
      ? 'Buscando el sujeto…'
      : 'Preparando la IA (la primera vez tarda más)…',
    () => stop.abort(),
  );
  try {
    const mask = await services.ai.getMask(image(), {
      signal: stop.signal,
      onProgress: (f, t) => busy.update(f, t),
    });
    if (editor.state.doc?.id !== doc.id) return null;
    const sel = fromCanvas(mask, doc.width, doc.height, 'gray');
    if (!sel) uiActions.toast('No encontré un sujeto claro en la imagen', 'err');
    return sel;
  } catch (e) {
    if (!isAbort(e)) {
      console.error(e);
      uiActions.toast(userMessage(e), 'err');
    }
    return null;
  } finally {
    busy.done();
  }
}

export async function selectSubject(merge: (s: Selection) => Selection | null): Promise<void> {
  const sel = await findSubject(() => renderDoc(editor.doc));
  if (sel) editor.setSelection(merge(sel), 'Seleccionar sujeto');
}

/** Esconde el fondo con una máscara: se puede retocar con el pincel y no se pierde nada. */
export async function removeBackground(): Promise<void> {
  editor.settle();
  const act = editor.active();
  const layer = act?.type === 'raster' ? act : imageBelow(editor.doc.layers, act?.id ?? null);
  if (!layer) return uiActions.toast('Elegí una capa de imagen', 'err');
  if (layer.locked) return uiActions.toast('La capa está bloqueada', 'err');
  const { sel } = editor.state;
  const found = await findSubject(() =>
    renderRegion(
      [{ ...layer, mask: null, visible: true, opacity: 1, blend: 'source-over', clip: false }],
      editor.docRect,
    ),
  );
  if (!found || !tree.find(editor.doc.layers, layer.id)) return;
  // Con algo seleccionado, el recorte se limita a esa zona.
  const keep = sel ? combine(found, sel, 'intersect') : found;
  if (!keep) return uiActions.toast('En esa zona no hay un sujeto claro', 'err');
  editor.maskWith(layer.id, keep, 'Quitar fondo');
  uiActions.toast('Listo. Con el pincel podés ocultar o mostrar lo que falte.', 'ok');
}
