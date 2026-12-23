// Corrector: al soltar, borra lo pintado y lo reemplaza por textura cercana con el tono del lugar.
import { editor } from '@/core/editor';
import { paintTarget, PixelEdit } from '@/core/pixel-edit';
import { inflate, intersect, isEmpty, rect } from '@/core/rect';
import { uiActions } from '@/core/store';
import type { Stroke } from '@/core/stroke';
import type { Rect } from '@/core/types';
import { createCanvas, ctx2d } from '@/core/util';
import { useTools } from '../state';
import { heal, healMargin, type HealInput } from './heal-core';
import { createOriginTool } from './origin';
import { readSource } from './source';
import { useRetouch } from './state';

/** Más píxeles que esto van al worker, con espera a la vista. */
const BIG_WINDOW = 1_000_000;
const BIG_HOLE = 90_000;

const pixels = (r: Rect, all: boolean) => ctx2d(readSource(r, all), true).getImageData(0, 0, r.w, r.h).data;

/** Lo pintado, recortado por la selección, dentro de la zona `r`. */
function maskIn(alpha: Uint8Array, area: Rect, r: Rect): Uint8Array {
  const out = new Uint8Array(r.w * r.h);
  const { sel } = editor.state;
  const i = intersect(area, r);
  for (let y = i.y; y < i.y + i.h; y++)
    for (let x = i.x; x < i.x + i.w; x++) {
      const a = alpha[(y - area.y) * area.w + x - area.x]!;
      out[(y - r.y) * r.w + x - r.x] = sel ? Math.round((a * sel.data[y * sel.w + x]!) / 255) : a;
    }
  return out;
}

function inWorker(input: HealInput): Promise<Uint8ClampedArray<ArrayBuffer>> {
  return new Promise((resolve) => {
    // Si el navegador no deja usar workers, se calcula acá: tarda igual, pero la pantalla queda quieta.
    const here = () => resolve(heal(input));
    let w: Worker;
    try {
      w = new Worker(new URL('../../workers/heal.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return setTimeout(here, 30);
    }
    w.onmessage = (e: MessageEvent<Uint8ClampedArray<ArrayBuffer>>) => {
      w.terminate();
      resolve(e.data);
    };
    w.onerror = (e) => {
      e.preventDefault();
      w.terminate();
      here();
    };
    w.postMessage(input);
  });
}

function write(r: Rect, out: Uint8ClampedArray<ArrayBuffer>, all: boolean): void {
  const target = paintTarget({ allowMask: false });
  if (!target) return;
  const c = createCanvas(r.w, r.h);
  ctx2d(c, true).putImageData(new ImageData(out, r.w, r.h), 0, 0);
  const edit = new PixelEdit(target);
  // En la propia capa no se inventa contenido donde es transparente; con todas, el resultado va aunque esté vacía.
  edit.put(r, c, {
    op: all ? 'source-over' : 'source-atop',
    alpha: useTools.getState().brushes.heal.opacity,
  });
  edit.commit('Corrector');
}

function finish(s: Stroke): void {
  const area = s.area && intersect(s.area, editor.docRect);
  if (!area || isEmpty(area)) return s.cancel();
  const alpha = s.alpha(area);
  // Lo que se veía al pintar era provisorio: desde acá la capa está como antes del trazo.
  s.cancel();
  const { healAuto, allLayers } = useRetouch.getState();
  const all = allLayers.heal;
  const small = maskIn(alpha, area, area);
  if (!small.some((v) => v)) return;
  const margin = healAuto ? healMargin(small, area.w, area.h) : 8;
  const r = intersect(inflate(area, margin), editor.docRect);
  const data = pixels(r, all);
  const mask = maskIn(alpha, area, r);
  if (!all && !mask.some((v, i) => v && data[i * 4 + 3])) {
    uiActions.toast('Esta capa está vacía ahí: activá «Todas las capas» o elegí otra', 'err');
    return;
  }
  const input: HealInput = { w: r.w, h: r.h, data, mask };
  const { shift } = controller;
  if (!healAuto && shift) input.source = pixels(rect(r.x + shift.dx, r.y + shift.dy, r.w, r.h), all);

  if (r.w * r.h <= BIG_WINDOW && area.w * area.h <= BIG_HOLE) return write(r, heal(input), all);
  const { rev, activeId, doc } = editor.state;
  const busy = uiActions.busy('Corrigiendo…');
  void inWorker(input)
    .then((out) => {
      const now = editor.state;
      if (now.rev === rev && now.activeId === activeId && now.doc?.id === doc?.id) write(r, out, all);
    })
    .finally(() => busy.done());
}

let tint: HTMLCanvasElement | null = null;
/** Velo de color sobre lo que se está marcando. */
function veil(r: Rect): HTMLCanvasElement {
  if (!tint || tint.width !== r.w || tint.height !== r.h) tint = createCanvas(r.w, r.h);
  const g = ctx2d(tint, true);
  g.clearRect(0, 0, r.w, r.h);
  g.fillStyle = 'rgba(59,139,255,.5)';
  g.fillRect(0, 0, r.w, r.h);
  return tint;
}

export const controller = createOriginTool('heal', {
  label: 'Corrector',
  enabled: () => !useRetouch.getState().healAuto,
  plain: () => ({ kind: 'fill', fill: veil }),
  finish,
});
