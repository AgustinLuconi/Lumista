// Borrado de objetos, para el hilo principal.
// Contrato: inpaint(imageCanvas, maskCanvas, {onProgress}) → HTMLCanvasElement (mismo tamaño).
// La máscara marca el hueco con píxeles claros y opacos (blanco sobre negro o sobre transparente).
//
// Primero usa un modelo de IA (MI-GAN, en src/workers/inpaint-ai.worker.ts). Si no se puede cargar (primera vez
// sin conexión, poca memoria) o la zona tiene transparencias, usa PatchMatch, que no necesita descargar nada.
import { assetUrl, MODELS_AS_BASE64, modelUrl } from '@/core/assets';
import { createCanvas, ctx2d } from '@/core/util';
import type { EraseRequest, EraseResult, FromEraser, ToEraser } from '@/workers/inpaint-ai.worker';
import type { InpaintWorkerMessage } from '@/workers/inpaint.worker';
import { abortError, isAbort, UserFacingError } from './errors';
import { growFor, planCrop, planRegions, transparency } from './inpaint-regions';
import {
  cropMask,
  featherBlend,
  inpaintCore,
  maskFromRGBA,
  shrinkMask,
  workRegion,
  type Box,
  type InpaintInput,
} from './patchmatch';
import type { AIProgress } from './segment';

/** Lado máximo de la zona que se procesa (si es más grande, se achica). */
export const MAX_SIDE = 1100;
/** Píxeles extra alrededor de la marca (evita halos del objeto borrado). */
export const DILATE = 4;

/** Tamaño del modelo (para mostrar el avance). */
const INPAINT_MODEL_BYTES = 7_607_471;
/** Lo que se descarga la primera vez, comprimido: el modelo y el motor wasm. */
export const INPAINT_DOWNLOAD = 10_000_000;
/** Lado máximo de un recorte para la IA: más grande no entra cómodo en la memoria de un celular. */
const MAX_CROP = 3200;

/** Datos de la última corrida (para medir). */
export const inpaintStats = {
  engine: null as 'ia' | 'patchmatch' | null,
  lastMs: 0,
  modelMs: 0,
  detailMs: 0,
  regions: 0,
};

/** Corre el algoritmo en un Web Worker; devuelve null si el worker no está disponible. */
function runInWorker(
  payload: InpaintInput,
  onProgress?: (f: number) => void,
  signal?: AbortSignal,
): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve, reject) => {
    let w: Worker;
    try {
      w = new Worker(new URL('../../workers/inpaint.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(null);
      return;
    }
    signal?.addEventListener('abort', () => (w.terminate(), reject(abortError())), { once: true });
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

/** Relleno sin modelo, sobre `out`. */
async function patchMatchInto(
  out: HTMLCanvasElement,
  mask: Uint8Array,
  box: Box,
  { onProgress, signal }: AIProgress,
): Promise<void> {
  const W = out.width;
  const H = out.height;
  const og = ctx2d(out, true);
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

  let result: Uint8ClampedArray;
  try {
    const fromWorker = await runInWorker(payload, onProgress, signal);
    // Plan B: mismo algoritmo en el hilo principal, cediendo el control entre pasos.
    result =
      fromWorker ??
      (await inpaintCore(payload, {
        onProgress,
        pause: () => new Promise((res) => setTimeout(res, 0)),
      }));
  } catch (e) {
    if (isAbort(e)) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    // "No hay suficiente imagen alrededor…" se puede mostrar tal cual; el resto, con un mensaje genérico.
    throw msg.startsWith('No hay') ? new UserFacingError(msg, { cause: e }) : e;
  }
  onProgress?.(1);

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
}

// ---------- IA ----------

let eraser: Worker | null = null;
let ready = false;
let seq = 0;

/** true si el modelo de borrar ya está cargado (la primera vez se descarga). */
export const isInpaintReady = (): boolean => ready;

function runEraser(
  req: EraseRequest,
  onProgress: (fraction: number, label: string) => void,
  signal?: AbortSignal,
): Promise<EraseResult> {
  return new Promise((resolve, reject) => {
    eraser ??= new Worker(new URL('../../workers/inpaint-ai.worker.ts', import.meta.url), { type: 'module' });
    const w = eraser;
    const id = ++seq;
    const finish = () => {
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    // Tras una falla (por ejemplo, sin memoria) el worker se descarta: el próximo intento empieza limpio.
    const fail = (message: string | DOMException) => {
      finish();
      w.terminate();
      if (eraser === w) eraser = null;
      ready = false;
      reject(typeof message === 'string' ? new Error(message) : message);
    };
    const onAbort = () => fail(abortError());
    signal?.addEventListener('abort', onAbort, { once: true });
    const onMessage = (e: MessageEvent<FromEraser>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'progress') return onProgress(m.fraction, m.label);
      if (m.type === 'error') return fail(m.message);
      finish();
      ready = true;
      resolve(m);
    };
    const onError = (e: ErrorEvent) => {
      e.preventDefault();
      fail(e.message || 'No arrancó el proceso de IA');
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    w.postMessage({ id, ...req } satisfies ToEraser, [req.data.buffer]);
  });
}

/** Marca dentro de un rectángulo, en coordenadas del recorte. */
function maskIn(mask: Uint8Array, W: number, crop: { x: number; y: number; w: number; h: number }, b: Box) {
  const own = new Uint8Array(crop.w * crop.h);
  for (let y = b.y0; y <= b.y1; y++)
    own.set(mask.subarray(y * W + b.x0, y * W + b.x1 + 1), (y - crop.y) * crop.w + b.x0 - crop.x);
  return own;
}

/** Borra con el modelo, zona por zona, sobre `out`. Devuelve false si alguna zona no es para el modelo. */
async function eraseWithAI(
  out: HTMLCanvasElement,
  mask0: Uint8Array,
  { onProgress, signal }: AIProgress,
): Promise<boolean> {
  const W = out.width;
  const H = out.height;
  const g = ctx2d(out, true);
  const mask = mask0.slice();
  const boxes = planRegions(mask, W, H);
  inpaintStats.regions = boxes.length;
  inpaintStats.modelMs = inpaintStats.detailMs = 0;
  for (const [i, b] of boxes.entries()) {
    signal?.throwIfAborted();
    const crop = planCrop(b, W, H);
    let own: Uint8Array = maskIn(mask, W, crop, b);
    let others: Uint8Array | null = cropMask(mask, W, crop);
    let pending = false;
    for (let p = 0; p < own.length; p++)
      if (own[p]) others[p] = 0;
      else if (others[p]) pending = true;
    if (!pending) others = null;

    // Recortes enormes: se trabaja achicado y el parche se agranda al pegarlo.
    const s = Math.min(1, MAX_CROP / Math.max(crop.w, crop.h));
    const w = Math.round(crop.w * s);
    const h = Math.round(crop.h * s);
    let data: Uint8ClampedArray<ArrayBuffer>;
    if (s < 1) {
      const c = createCanvas(w, h);
      const cg = ctx2d(c, true);
      cg.imageSmoothingQuality = 'high';
      cg.drawImage(out, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
      data = cg.getImageData(0, 0, w, h).data;
      own = shrinkMask(own, crop.w, crop.h, w, h);
      if (others) others = shrinkMask(others, crop.w, crop.h, w, h);
    } else data = g.getImageData(crop.x, crop.y, w, h).data;
    if (transparency(data, own) > 0.02) return false;

    const grow = Math.max(3, Math.round(growFor(b) * s));
    const x0 = Math.max(0, Math.floor((b.x0 - crop.x) * s) - grow - 1);
    const y0 = Math.max(0, Math.floor((b.y0 - crop.y) * s) - grow - 1);
    const area = {
      x: x0,
      y: y0,
      w: Math.min(w, Math.ceil((b.x1 + 1 - crop.x) * s) + grow + 1) - x0,
      h: Math.min(h, Math.ceil((b.y1 + 1 - crop.y) * s) + grow + 1) - y0,
    };
    const part = (f: number, label: string) =>
      onProgress?.(
        i ? 0.8 + (0.2 * (i + (f - 0.8) * 5)) / boxes.length : f <= 0.8 ? f : 0.8 + (f - 0.8) / boxes.length,
        boxes.length > 1 && f > 0.8 ? `Borrando ${i + 1} de ${boxes.length}…` : label,
      );
    const r = await runEraser(
      {
        wasmPaths: assetUrl('ort/'),
        modelUrl: modelUrl('migan.onnx'),
        base64: MODELS_AS_BASE64,
        bytes: INPAINT_MODEL_BYTES,
        data,
        width: w,
        height: h,
        own,
        others,
        grow,
        area,
      },
      part,
      signal,
    );
    const c = createCanvas(area.w, area.h);
    ctx2d(c).putImageData(new ImageData(r.patch, area.w, area.h), 0, 0);
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, crop.x + area.x / s, crop.y + area.y / s, area.w / s, area.h / s);
    for (let y = b.y0; y <= b.y1; y++) mask.fill(0, y * W + b.x0, y * W + b.x1 + 1);
    inpaintStats.modelMs += r.modelMs;
    inpaintStats.detailMs += r.detailMs;
  }
  return true;
}

// ---------- API ----------

/** Rellena lo marcado en blanco en maskCanvas (se estira al tamaño de la imagen). */
export async function inpaint(
  image: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  opts: AIProgress & { engine?: 'patchmatch'; onFallback?: () => void } = {},
): Promise<HTMLCanvasElement> {
  const W = image.width;
  const H = image.height;
  const copy = () => {
    const c = createCanvas(W, H);
    ctx2d(c, true).drawImage(image, 0, 0);
    return c;
  };
  const mg = ctx2d(createCanvas(W, H), true);
  mg.drawImage(maskCanvas, 0, 0, W, H);
  const { mask, box } = maskFromRGBA(mg.getImageData(0, 0, W, H).data, W, H);
  if (!box) return copy();

  const t0 = performance.now();
  if (opts.engine !== 'patchmatch')
    try {
      const out = copy();
      if (await eraseWithAI(out, mask, opts)) {
        inpaintStats.engine = 'ia';
        inpaintStats.lastMs = Math.round(performance.now() - t0);
        opts.onProgress?.(1);
        return out;
      }
    } catch (e) {
      if (isAbort(e)) throw e;
      console.warn('[borrar] sin el modelo de IA, sigo con el método sin descarga.', e);
      opts.onFallback?.();
    }
  opts.onProgress?.(0, 'Borrando…');
  const out = copy();
  await patchMatchInto(out, mask, box, opts);
  inpaintStats.engine = 'patchmatch';
  inpaintStats.lastMs = Math.round(performance.now() - t0);
  return out;
}
