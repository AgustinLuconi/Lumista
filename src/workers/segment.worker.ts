// Worker de "quitar fondo": corre U²-Net pequeño (u2netp, Apache-2.0) con ONNX Runtime Web (wasm, un hilo)
// y afina el borde con un filtro guiado. Si el navegador no deja crear workers, segment.ts importa este
// mismo archivo en el hilo principal y llama a runSegment() directamente.
import * as ort from 'onnxruntime-web/wasm';
import {
  MODEL_SIZE,
  decodeBase64,
  downloadLabel,
  guidedFilter,
  normalizePrediction,
  resizeGray,
  toTensorData,
} from '@/lib/ai/mask';

export interface SegmentRequest {
  /** Carpeta absoluta de los .wasm de ONNX Runtime (termina en /). */
  wasmPaths: string;
  /** URL absoluta del modelo (.onnx o .onnx.b64.txt). */
  modelUrl: string;
  /** El modelo viene como texto base64. */
  base64: boolean;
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

type Progress = (fraction: number, label: string) => void;

const FALLBACK_SIZE = { onnx: 4_574_861, b64: 6_099_816 };
let session: Promise<ort.InferenceSession> | null = null;

/** Descarga el modelo informando el avance (0 → 0,75). */
async function fetchModel(url: string, base64: boolean, onProgress: Progress): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} al cargar el modelo`);
  const total = Number(res.headers.get('content-length')) || FALLBACK_SIZE[base64 ? 'b64' : 'onnx'];
  const raw = new Uint8Array(total);
  let buf = raw;
  let got = 0;
  const reader = res.body?.getReader();
  if (!reader) buf = new Uint8Array(await res.arrayBuffer());
  else
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (got + value.length > buf.length) {
        const bigger = new Uint8Array(Math.max(buf.length * 2, got + value.length));
        bigger.set(buf.subarray(0, got));
        buf = bigger;
      }
      buf.set(value, got);
      got += value.length;
      onProgress(Math.min(0.75, (got / total) * 0.75), downloadLabel(got, total));
    }
  const bytes = reader ? buf.subarray(0, got) : buf;
  return base64 ? decodeBase64(new TextDecoder().decode(bytes)) : bytes;
}

function getSession(req: SegmentRequest, onProgress: Progress): Promise<ort.InferenceSession> {
  if (!session) {
    session = (async () => {
      onProgress(0.02, 'Preparando el motor de IA…');
      // Sin crossOriginIsolation no hay hilos: un solo hilo y wasm desde la carpeta de la app.
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = req.wasmPaths;
      ort.env.logLevel = 'error';
      const model = await fetchModel(req.modelUrl, req.base64, onProgress);
      onProgress(0.8, 'Iniciando el modelo…');
      return ort.InferenceSession.create(model, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
    })();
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
  return { mask: guidedFilter(up, data, width, height, radius), width, height };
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
