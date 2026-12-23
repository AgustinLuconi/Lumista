// IA de "quitar fondo" para el hilo principal. El modelo (U²-Net pequeño) corre en un Web Worker
// (src/workers/segment.worker.ts); si el navegador no deja crear workers, corre acá mismo.
//
// Contrato (lo usan bg-remove y stickers):
//   getMask(source, {onProgress})          → canvas gris (blanco = sujeto) del tamaño de la fuente
//   removeBackground(source, {onProgress}) → canvas con el fondo transparente, del tamaño de la fuente
// Extras: refineMask, applyMask, maskToAlpha, blurImage, isModelReady.
import { assetUrl, MODELS_AS_BASE64, modelUrl } from '@/core/assets';
import { createCanvas, ctx2d } from '@/core/util';
import type { FromWorker, SegmentRequest, SegmentResult, ToWorker } from '@/workers/segment.worker';
import { abortError, isAbort, UserFacingError } from './errors';
import {
  MODEL_SIZE,
  blurRGBAInPlace,
  fitSize,
  friendlyMessage,
  grayToAlphaInPlace,
  grayToRGBA,
  guideRadius,
  refineMaskData,
  rgbaToGray,
  type RefineOptions,
} from './mask';

export interface AIProgress {
  onProgress?: (fraction: number, label?: string) => void;
  signal?: AbortSignal;
}

type Source = HTMLCanvasElement | HTMLImageElement;

/** Lado máximo al que se afina el borde con el filtro guiado. */
const GUIDE_SIDE = 1024;

let modelReady = false;
/** Indica si el modelo ya se cargó (para avisar que la primera vez tarda más). */
export const isModelReady = (): boolean => modelReady;

const srcSize = (s: Source): [number, number] =>
  s instanceof HTMLImageElement ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height];

/** Achica en pasos de a la mitad para que el resultado no quede con serrucho. */
export function resizeTo(src: Source, w: number, h: number): HTMLCanvasElement {
  let [cw, ch] = srcSize(src);
  let cur: Source = src;
  while (cw / 2 > w && ch / 2 > h) {
    const half = createCanvas(cw / 2, ch / 2);
    const g = ctx2d(half);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, half.width, half.height);
    cur = half;
    cw = half.width;
    ch = half.height;
  }
  const out = createCanvas(w, h);
  const g = ctx2d(out, true);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, out.width, out.height);
  return out;
}

const pixels = (c: HTMLCanvasElement): Uint8ClampedArray<ArrayBuffer> =>
  ctx2d(c, true).getImageData(0, 0, c.width, c.height).data;

// ---------- worker ----------

type OnProgress = (fraction: number, label: string) => void;

interface Pending {
  req: SegmentRequest;
  onProgress: OnProgress;
  resolve: (r: SegmentResult) => void;
  reject: (e: unknown) => void;
}

let worker: Worker | null = null;
let workerBroken = false;
let seq = 0;
const pending = new Map<number, Pending>();

function startWorker(): Worker | null {
  if (worker || workerBroken) return worker;
  try {
    const w = new Worker(new URL('../../workers/segment.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      const p = pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') return p.onProgress(m.fraction, m.label);
      pending.delete(m.id);
      if (m.type === 'done') p.resolve(m);
      else p.reject(new Error(m.message));
    };
    // El worker no pudo arrancar (CSP, navegador viejo…): seguimos en el hilo principal.
    w.onerror = (e) => {
      e.preventDefault();
      console.warn('[segment] el worker falló; sigo en el hilo principal.', e.message);
      w.terminate();
      worker = null;
      workerBroken = true;
      const list = [...pending.values()];
      pending.clear();
      for (const p of list) runOnMainThread(p.req, p.onProgress).then(p.resolve, p.reject);
    };
    worker = w;
  } catch (e) {
    console.warn('[segment] no se pudo crear el worker; sigo en el hilo principal.', e);
    workerBroken = true;
  }
  return worker;
}

async function runOnMainThread(req: SegmentRequest, onProgress: OnProgress): Promise<SegmentResult> {
  const { runSegment } = await import('@/workers/segment.worker');
  return runSegment(req, onProgress);
}

function runSegmentation(
  req: SegmentRequest,
  onProgress: OnProgress,
  signal?: AbortSignal,
): Promise<SegmentResult> {
  const w = startWorker();
  if (!w) return runOnMainThread(req, onProgress);
  return new Promise<SegmentResult>((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { req, onProgress, resolve, reject });
    signal?.addEventListener(
      'abort',
      () => {
        // El modelo no se puede frenar a mitad de camino: se corta el worker y el próximo pedido arranca otro.
        if (!pending.delete(id)) return;
        w.terminate();
        if (worker === w) worker = null;
        modelReady = false;
        reject(abortError());
      },
      { once: true },
    );
    // Se copian (no se transfieren) por si hay que repetir el pedido en el hilo principal.
    w.postMessage({ id, ...req } satisfies ToWorker);
  });
}

/** Solo para pruebas: fuerza el cálculo en el hilo principal. */
export function _disableWorkerForTests(): void {
  worker?.terminate();
  worker = null;
  workerBroken = true;
}

/** Dónde corre la IA ahora: 'worker', 'main' (sin worker) o 'idle' (todavía no arrancó). */
export const segmentRuntime = (): 'worker' | 'main' | 'idle' =>
  worker ? 'worker' : workerBroken ? 'main' : 'idle';

// ---------- API ----------

/**
 * Máscara del sujeto: canvas opaco en escala de grises del tamaño de la fuente (blanco = sujeto).
 * guided: afina el borde con la foto (por defecto sí).
 */
export async function getMask(
  source: Source,
  { onProgress, signal, guided = true }: AIProgress & { guided?: boolean } = {},
): Promise<HTMLCanvasElement> {
  const [w, h] = srcSize(source);
  if (!w || !h) throw new UserFacingError('La imagen está vacía');
  const report = (f: number, label?: string) => onProgress?.(f, label);
  let guide: SegmentRequest['guide'] = null;
  if (guided) {
    const [gw, gh] = fitSize(w, h, GUIDE_SIDE);
    guide = { data: pixels(resizeTo(source, gw, gh)), width: gw, height: gh, radius: guideRadius(gw, gh) };
  }
  const req: SegmentRequest = {
    wasmPaths: assetUrl('ort/'),
    modelUrl: modelUrl('u2netp.onnx'),
    base64: MODELS_AS_BASE64,
    input: pixels(resizeTo(source, MODEL_SIZE, MODEL_SIZE)),
    guide,
  };
  let r: SegmentResult;
  try {
    r = await runSegmentation(req, report, signal);
    signal?.throwIfAborted();
  } catch (e) {
    if (isAbort(e)) throw e;
    console.error('[segment]', e);
    const raw = String((e as Error | null)?.message ?? e);
    // Sin conexión solo importa si el modelo todavía no se había cargado.
    const offline = !modelReady && typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new UserFacingError(friendlyMessage(raw, { offline }), { cause: e });
  }
  modelReady = true;
  const small = createCanvas(r.width, r.height);
  ctx2d(small).putImageData(new ImageData(grayToRGBA(r.mask), r.width, r.height), 0, 0);
  const mask = createCanvas(w, h);
  const g = ctx2d(mask);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(small, 0, 0, w, h);
  report(1, 'Listo');
  return mask;
}

/** Convierte una máscara gris (opaca) en una máscara de alfa (blanca, alfa = gris). */
export function maskToAlpha(mask: HTMLCanvasElement, w = mask.width, h = mask.height): HTMLCanvasElement {
  const c = createCanvas(w, h);
  const g = ctx2d(c, true);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(mask, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height);
  grayToAlphaInPlace(d.data);
  g.putImageData(d, 0, 0);
  return c;
}

/**
 * Aplica una máscara (de cualquier tamaño, se estira) a la fuente: canvas con transparencia.
 * La máscara se pasa a alfa en su propio tamaño y después se estira con suavizado: con fotos grandes
 * (por ejemplo 4000 px) evita recorrer millones de píxeles en el hilo principal.
 */
export function applyMask(source: Source, mask: HTMLCanvasElement): HTMLCanvasElement {
  const [w, h] = srcSize(source);
  const out = createCanvas(w, h);
  const g = ctx2d(out);
  g.drawImage(source, 0, 0, w, h);
  g.globalCompositeOperation = 'destination-in';
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(maskToAlpha(mask), 0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  return out;
}

/** Copia de la fuente con el fondo transparente. */
export async function removeBackground(source: Source, opts: AIProgress = {}): Promise<HTMLCanvasElement> {
  const mask = await getMask(source, opts);
  return applyMask(source, mask);
}

/** Refina una máscara gris (umbral 0..1, agrandar/achicar y suavizar). Devuelve un canvas nuevo. */
export function refineMask(mask: HTMLCanvasElement, opts: RefineOptions = {}): HTMLCanvasElement {
  const { width: w, height: h } = mask;
  const gray = refineMaskData(rgbaToGray(pixels(mask)), w, h, opts);
  const out = createCanvas(w, h);
  ctx2d(out).putImageData(new ImageData(grayToRGBA(gray), w, h), 0, 0);
  return out;
}

/** Desenfoca una imagen (para "fondo desenfocado"): achica, desenfoca y devuelve un canvas chico. */
export function blurImage(source: Source, strength = 20, maxSide = 480): HTMLCanvasElement {
  const [w, h] = srcSize(source);
  const s = Math.min(1, maxSide / Math.max(w, h));
  const small = resizeTo(source, ...fitSize(w, h, maxSide));
  const g = ctx2d(small, true);
  const d = g.getImageData(0, 0, small.width, small.height);
  blurRGBAInPlace(d.data, small.width, small.height, Math.max(1, Math.round((strength * s) / 2)));
  g.putImageData(d, 0, 0);
  return small;
}
