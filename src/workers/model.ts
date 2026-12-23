// Lo que comparten los workers de IA: motor ONNX Runtime (wasm, un hilo) y descarga de modelos con avance.
import * as ort from 'onnxruntime-web/wasm';
import { decodeBase64, downloadLabel } from '@/lib/ai/mask';

export type Progress = (fraction: number, label: string) => void;

export interface ModelSource {
  /** Carpeta absoluta de los .wasm de ONNX Runtime (termina en /). */
  wasmPaths: string;
  /** URL absoluta del modelo (.onnx o .onnx.b64.txt). */
  modelUrl: string;
  /** El modelo viene como texto base64. */
  base64: boolean;
}

/** Descarga el modelo informando el avance (0 → 0,75). `size`: bytes del .onnx, por si el servidor no lo dice. */
async function fetchModel(m: ModelSource, size: number, onProgress: Progress): Promise<Uint8Array> {
  const res = await fetch(m.modelUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status} al cargar el modelo`);
  const total = Number(res.headers.get('content-length')) || (m.base64 ? Math.ceil(size / 3) * 4 : size);
  let buf = new Uint8Array(total);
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
  return m.base64 ? decodeBase64(new TextDecoder().decode(bytes)) : bytes;
}

export async function createSession(
  m: ModelSource,
  size: number,
  onProgress: Progress,
): Promise<ort.InferenceSession> {
  onProgress(0.02, 'Preparando el motor de IA…');
  // Sin crossOriginIsolation no hay hilos: un solo hilo y wasm desde la carpeta de la app.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = m.wasmPaths;
  ort.env.logLevel = 'error';
  const model = await fetchModel(m, size, onProgress);
  onProgress(0.8, 'Iniciando el modelo…');
  return ort.InferenceSession.create(model, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
}
