// Borrado de objetos ("relleno según contenido") sin modelo de IA, para el hilo principal.
// Contrato: inpaint(imageCanvas, maskCanvas, {onProgress}) → HTMLCanvasElement (mismo tamaño).
// La máscara marca el hueco con píxeles claros y opacos (blanco sobre negro o sobre transparente).
// Si más adelante se suma un modelo (p. ej. LaMa), se puede enchufar acá sin cambiar el contrato.
import { createCanvas, ctx2d } from '@/core/util';
import type { InpaintWorkerMessage } from '@/workers/inpaint.worker';
import { UserFacingError } from './errors';
import {
  cropMask,
  featherBlend,
  inpaintCore,
  maskFromRGBA,
  shrinkMask,
  workRegion,
  type InpaintInput,
} from './patchmatch';
import type { AIProgress } from './segment';

/** Lado máximo de la zona que se procesa (si es más grande, se achica). */
export const MAX_SIDE = 1100;
/** Píxeles extra alrededor de la marca (evita halos del objeto borrado). */
export const DILATE = 4;

/** Datos de la última corrida (para medir). */
export const inpaintStats = { lastMs: 0, usedWorker: false, size: [0, 0] as [number, number] };

/** Corre el algoritmo en un Web Worker; devuelve null si el worker no está disponible. */
function runInWorker(
  payload: InpaintInput,
  onProgress?: (f: number) => void,
): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve, reject) => {
    let w: Worker;
    try {
      w = new Worker(new URL('../../workers/inpaint.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(null);
      return;
    }
    let started = false;
    w.onmessage = (e: MessageEvent<InpaintWorkerMessage>) => {
      const msg = e.data;
      started = true;
      if (msg.type === 'progress') onProgress?.(msg.value);
      else if (msg.type === 'done') {
        w.terminate();
        resolve(msg.result);
      } else {
        w.terminate();
        reject(new Error(msg.message));
      }
    };
    w.onerror = (e) => {
      e.preventDefault();
      w.terminate();
      if (!started) resolve(null);
      else reject(new Error('Falló el proceso de borrado'));
    };
    w.postMessage(payload);
  });
}

/** Rellena lo marcado en blanco en maskCanvas (se estira al tamaño de la imagen). */
export async function inpaint(
  image: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  { onProgress }: AIProgress = {},
): Promise<HTMLCanvasElement> {
  const W = image.width;
  const H = image.height;
  const out = createCanvas(W, H);
  const og = ctx2d(out, true);
  og.drawImage(image, 0, 0);

  const mc = createCanvas(W, H);
  const mg = ctx2d(mc, true);
  mg.drawImage(maskCanvas, 0, 0, W, H);
  const { mask, box } = maskFromRGBA(mg.getImageData(0, 0, W, H).data, W, H);
  if (!box) return out;

  // Zona de trabajo: el rectángulo de la marca más un margen generoso (de ahí salen las texturas).
  const r = workRegion(box, W, H);
  const region = og.getImageData(r.x, r.y, r.w, r.h);
  const rmask = cropMask(mask, W, r);

  // Si la zona es enorme, se procesa achicada y después se agranda (más rápido, algo más suave).
  const s = Math.min(1, MAX_SIDE / Math.max(r.w, r.h));
  let payload: InpaintInput;
  if (s < 1) {
    const sw = Math.max(1, Math.round(r.w * s));
    const sh = Math.max(1, Math.round(r.h * s));
    const b = createCanvas(sw, sh);
    const bg = ctx2d(b, true);
    bg.imageSmoothingQuality = 'high';
    bg.drawImage(out, r.x, r.y, r.w, r.h, 0, 0, sw, sh);
    payload = {
      width: sw,
      height: sh,
      data: bg.getImageData(0, 0, sw, sh).data,
      mask: shrinkMask(rmask, r.w, r.h, sw, sh),
      dilate: Math.ceil(DILATE * s) + 1,
    };
  } else {
    payload = { width: r.w, height: r.h, data: region.data, mask: rmask, dilate: DILATE };
  }

  const t0 = performance.now();
  let result: Uint8ClampedArray;
  try {
    const fromWorker = await runInWorker(payload, onProgress);
    inpaintStats.usedWorker = !!fromWorker;
    // Plan B: mismo algoritmo en el hilo principal, cediendo el control entre pasos.
    result =
      fromWorker ??
      (await inpaintCore(payload, {
        onProgress,
        pause: () => new Promise((res) => setTimeout(res, 0)),
      }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // "No hay suficiente imagen alrededor…" se puede mostrar tal cual; el resto, con un mensaje genérico.
    throw msg.startsWith('No hay') ? new UserFacingError(msg, { cause: e }) : e;
  }
  onProgress?.(1);
  inpaintStats.lastMs = Math.round(performance.now() - t0);
  inpaintStats.size = [payload.width, payload.height];

  // Resultado al tamaño de la zona.
  let filled: Uint8ClampedArray;
  if (s < 1) {
    const b = createCanvas(payload.width, payload.height);
    ctx2d(b).putImageData(new ImageData(new Uint8ClampedArray(result), payload.width, payload.height), 0, 0);
    const a = createCanvas(r.w, r.h);
    const ag = ctx2d(a, true);
    ag.imageSmoothingQuality = 'high';
    ag.drawImage(b, 0, 0, r.w, r.h);
    filled = ag.getImageData(0, 0, r.w, r.h).data;
  } else filled = result;

  // Mezcla con borde suave: adentro de la marca se usa el relleno y se funde hacia afuera.
  featherBlend(region.data, filled, rmask, r.w, r.h, DILATE);
  og.putImageData(region, r.x, r.y);
  return out;
}
