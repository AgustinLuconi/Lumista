// Selección del sujeto con IA (U²-Net, corre en el navegador).
import { editor } from '@/core/editor';
import { fromCanvas, type Selection } from '@/core/selection';
import { uiActions } from '@/core/store';
import { renderDoc } from '@/core/compose';
import { userMessage } from '@/lib/ai/errors';
import { services } from '@/services';

export async function selectSubject(merge: (s: Selection) => Selection | null): Promise<void> {
  const { doc } = editor;
  const busy = uiActions.busy(
    services.ai.isSegmentationReady()
      ? 'Buscando el sujeto…'
      : 'Preparando la IA (la primera vez tarda más)…',
  );
  try {
    const mask = await services.ai.getMask(renderDoc(doc), { onProgress: (f, t) => busy.update(f, t) });
    if (editor.state.doc?.id !== doc.id) return;
    const sel = fromCanvas(mask, doc.width, doc.height, 'gray');
    if (!sel) return uiActions.toast('No encontré un sujeto claro en la imagen', 'err');
    editor.setSelection(merge(sel), 'Seleccionar sujeto');
  } catch (e) {
    console.error(e);
    uiActions.toast(userMessage(e), 'err');
  } finally {
    busy.done();
  }
}
