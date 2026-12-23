// Borra lo marcado: arma la zona a procesar, llama a la IA y guarda el resultado en un solo paso.
import { create } from 'zustand';
import { Bitmap } from '@/core/bitmap';
import { renderRegion } from '@/core/compose';
import { editor, makeRaster } from '@/core/editor';
import { paintTarget, PixelEdit } from '@/core/pixel-edit';
import { inflate, intersect, rect, roundOut } from '@/core/rect';
import { uiActions } from '@/core/store';
import * as tree from '@/core/tree';
import type { Layer, RasterLayer, Rect } from '@/core/types';
import { createCanvas, ctx2d, nextFrame } from '@/core/util';
import { isAbort, userMessage } from '@/lib/ai/errors';
import { services } from '@/services';
import { redrawOverlay } from '../overlay';
import { marks } from './marks';

interface EraseOptions {
  /** Borrar apenas se suelta el dedo. */
  auto: boolean;
  /** Mirar todas las capas y no solo la activa. */
  allLayers: boolean;
  /** Dejar el relleno en una capa aparte. */
  newLayer: boolean;
}
export const useErase = create<EraseOptions>(() => ({ auto: false, allLayers: false, newLayer: false }));

/** Zona que hace falta leer: la marca y bastante alrededor, que es de donde sale el relleno. */
export function contextArea(b: Rect, doc: Rect): Rect {
  return intersect(roundOut(inflate(b, Math.max(512, Math.max(b.w, b.h) * 1.7))), doc);
}

/** Sin capas de ajuste: si el relleno va a una capa de abajo, el ajuste ya se le aplica después. */
const withoutAdjust = (layers: readonly Layer[]): Layer[] =>
  layers
    .filter((l) => l.type !== 'adjust')
    .map((l) => (l.type === 'group' ? { ...l, children: withoutAdjust(l.children) } : l));

/** Zona del documento tal como está en una sola capa, sin su opacidad ni su máscara. */
function layerPixels(l: RasterLayer, r: Rect): HTMLCanvasElement {
  const c = createCanvas(r.w, r.h);
  ctx2d(c, true).drawImage(l.bmp.canvas, l.x - r.x, l.y - r.y);
  return c;
}

/** Qué píxeles cambiaron (1) y el rectángulo que los contiene. null si no cambió nada. */
export function changedPixels(
  before: ArrayLike<number>,
  after: ArrayLike<number>,
  w: number,
): { map: Uint8Array; box: Rect } | null {
  const map = new Uint8Array(before.length / 4);
  let x0 = w;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0, p = 0; p < map.length; i += 4, p++) {
    if (
      before[i] === after[i] &&
      before[i + 1] === after[i + 1] &&
      before[i + 2] === after[i + 2] &&
      before[i + 3] === after[i + 3]
    )
      continue;
    map[p] = 1;
    const x = p % w;
    const y = (p / w) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    y1 = y;
  }
  return x1 < 0 ? null : { map, box: rect(x0, y0, x1 - x0 + 1, y1 - y0 + 1) };
}

let running = false;

export async function eraseMarked(): Promise<void> {
  const b = marks.bounds();
  if (!b || running) return;
  const { newLayer, allLayers } = useErase.getState();
  // En una capa nueva alcanza con poder leer; si no, la capa activa tiene que poder pintarse.
  const target = newLayer && allLayers ? null : paintTarget({ allowMask: false });
  if (!target && !(newLayer && allLayers)) return;
  running = true;
  const { doc } = editor;
  const { rev } = editor.state;
  const stop = new AbortController();
  const busy = uiActions.busy(
    services.ai.isInpaintReady() ? 'Borrando…' : 'Preparando la IA (la primera vez tarda más)…',
    () => stop.abort(),
  );
  try {
    await nextFrame(); // que se vea la espera antes de leer los píxeles
    const area = contextArea(b, editor.docRect);
    const source = allLayers
      ? renderRegion(newLayer ? doc.layers : withoutAdjust(doc.layers), area)
      : layerPixels(target!.layer as RasterLayer, area);
    let simple = false;
    const result = await services.ai.inpaint(source, marks.mask(area), {
      onProgress: (f, label) => busy.update(f, label),
      signal: stop.signal,
      onFallback: () => (simple = true),
    });
    if (editor.state.doc?.id !== doc.id || editor.state.rev !== rev) return;
    const filled = ctx2d(result, true).getImageData(0, 0, area.w, area.h);
    const diff = changedPixels(
      ctx2d(source, true).getImageData(0, 0, area.w, area.h).data,
      filled.data,
      area.w,
    );
    marks.clear();
    redrawOverlay();
    if (!diff) return;
    const { map, box: c } = diff;
    const r = rect(area.x + c.x, area.y + c.y, c.w, c.h);
    if (newLayer) {
      const bmp = new Bitmap([c.w, c.h]);
      for (let p = 0; p < map.length; p++) if (!map[p]) filled.data[p * 4 + 3] = 0;
      bmp.ctx.putImageData(filled, -c.x, -c.y);
      const l = makeRaster(tree.nextName(doc.layers, 'Relleno'), bmp, r.x, r.y);
      // Si se miraron todas las capas, el relleno va arriba de todo; si no, justo sobre la activa.
      const at = allLayers ? { parent: null, index: doc.layers.length } : editor.insertionPoint();
      editor.commit('Borrar objeto', {
        doc: { ...doc, layers: tree.insert(doc.layers, [l], at.parent, at.index) },
        activeId: allLayers ? l.id : editor.state.activeId,
        editMask: false,
      });
    } else {
      // Se cambian solo los píxeles del relleno. No se usa put(): la selección no tiene que recortarlo.
      const edit = new PixelEdit(target!);
      edit.touch(r);
      const now = edit.before(r);
      const ng = ctx2d(now, true);
      const px = ng.getImageData(0, 0, r.w, r.h);
      for (let y = 0; y < r.h; y++)
        for (let x = 0; x < r.w; x++) {
          const p = (c.y + y) * area.w + c.x + x;
          if (map[p]) px.data.set(filled.data.subarray(p * 4, p * 4 + 4), (y * r.w + x) * 4);
        }
      ng.putImageData(px, 0, 0);
      const t = edit.ctx;
      t.clearRect(r.x, r.y, r.w, r.h);
      t.drawImage(now, r.x, r.y);
      edit.changed(r);
      edit.commit('Borrar objeto');
    }
    if (simple) uiActions.toast('No pude cargar la IA y usé un método más simple. Con conexión queda mejor.');
  } catch (e) {
    if (isAbort(e)) return;
    console.error(e);
    uiActions.toast(userMessage(e, 'No se pudo borrar. Probá con una marca más chica.'), 'err');
  } finally {
    running = false;
    busy.done();
  }
}
