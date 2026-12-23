// Worker de "quitar fondo": corre U²-Net pequeño (u2netp, Apache-2.0) con ONNX Runtime Web (wasm, un hilo)
// y afina el borde con un filtro guiado. Si el navegador no deja crear workers, segment.ts importa este
// mismo archivo en el hilo principal y llama a runSegment() directamente.
import * as ort from 'onnxruntime-web/wasm';
import {
  MODEL_SIZE,
  cleanSubject,
  guidedFilter,
  normalizePrediction,
  resizeGray,
  toTensorData,
} from '@/lib/ai/mask';
import { createSession, type ModelSource, type Progress } from './model';

export interface SegmentRequest extends ModelSource {
  /** Píxeles RGBA de la foto achicada a MODEL_SIZE × MODEL_SIZE. */
  input: Uint8ClampedArray<ArrayBuffer>;
  /** Foto RGBA (hasta 1024 px) para el filtro guiado; null = sin afinar. */
  guide: { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; radius: number } | null;
}

export interface SegmentResult {
  /** Máscara gris (255 = sujeto) del tamaño de la guía, o de MODEL_SIZE si no hay guía. */
  mask: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

export type ToWorker = { id: number } & SegmentRequest;
export type FromWorker =
  | { id: number; type: 'progress'; fraction: number; label: string }
  | ({ id: number; type: 'done' } & SegmentResult)
  | { id: number; type: 'error'; message: string };

const MODEL_BYTES = 4_574_861;
let session: Promise<ort.InferenceSession> | null = null;

function getSession(req: SegmentRequest, onProgress: Progress): Promise<ort.InferenceSession> {
  if (!session) {
    session = createSession(req, MODEL_BYTES, onProgress);
    session.catch(() => (session = null)); // si falla, se puede reintentar
  }
  return session;
}

/** Corre el modelo y devuelve la máscara (afinada con la guía si la hay). */
export async function runSegment(req: SegmentRequest, onProgress: Progress): Promise<SegmentResult> {
  const s = await getSession(req, onProgress);
  onProgress(0.85, 'Buscando el sujeto…');
  const input = new ort.Tensor('float32', toTensorData(req.input), [1, 3, MODEL_SIZE, MODEL_SIZE]);
  const out = await s.run({ [s.inputNames[0]!]: input });
  const pred = out[s.outputNames[0]!]!.data as Float32Array; // d0 (ya pasa por sigmoide)
  input.dispose();
  const small = normalizePrediction(pred);
  if (!req.guide) return { mask: small, width: MODEL_SIZE, height: MODEL_SIZE };
  onProgress(0.95, 'Recortando…');
  const { data, width, height, radius } = req.guide;
  const up = resizeGray(small, MODEL_SIZE, MODEL_SIZE, width, height);
  const mask = guidedFilter(up, data, width, height, radius);
  return { mask: cleanSubject(mask, width, height, radius * 2), width, height };
}

// Dentro de un worker atiende mensajes; importado desde el hilo principal no hace nada más.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async (e: MessageEvent<ToWorker>) => {
    const { id, ...req } = e.data;
    const post = (m: FromWorker, transfer: Transferable[] = []) => self.postMessage(m, { transfer });
    try {
      const r = await runSegment(req, (fraction, label) => post({ id, type: 'progress', fraction, label }));
      post({ id, type: 'done', ...r }, [r.mask.buffer]);
    } catch (err) {
      console.error('[segment.worker]', err);
      post({ id, type: 'error', message: String((err as Error | null)?.message ?? err) });
    }
  };
}
