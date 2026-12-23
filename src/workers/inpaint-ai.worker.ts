// Worker de "borrar objeto" con IA: corre MI-GAN (Picsart AI Research, MIT) y le devuelve la definición al relleno.
import * as ort from 'onnxruntime-web/wasm';
import {
  AI_SIDE,
  dilate,
  featherPatch,
  findTwins,
  lowHole,
  lowSize,
  matchColor,
  modelInput,
  resizeRGB,
  takeOutput,
  upscale,
  type Area,
} from '@/lib/ai/inpaint-regions';
import { cropMask } from '@/lib/ai/patchmatch';
import { createSession, type ModelSource, type Progress } from './model';

export interface EraseRequest extends ModelSource {
  /** Tamaño del .onnx, para mostrar el avance. */
  bytes: number;
  /** Recorte de la foto (RGBA). */
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
  /** Lo que hay que borrar ahora (0/1). */
  own: Uint8Array;
  /** Otras marcas que todavía no se borraron: el modelo no tiene que mirarlas (0/1). */
  others: Uint8Array | null;
  /** Margen que se agrega alrededor de la marca. */
  grow: number;
  /** Zona del recorte que se devuelve (la marca más el margen). */
  area: Area;
}
export interface EraseResult {
  /** Parche RGBA del tamaño de `area`, con el borde fundido en el alfa. */
  patch: Uint8ClampedArray<ArrayBuffer>;
  /** Milisegundos del modelo y de recuperar el detalle. */
  modelMs: number;
  detailMs: number;
}
export type ToEraser = { id: number } & EraseRequest;
export type FromEraser =
  | { id: number; type: 'progress'; fraction: number; label: string }
  | ({ id: number; type: 'done' } & EraseResult)
  | { id: number; type: 'error'; message: string };

let session: Promise<ort.InferenceSession> | null = null;

async function erase(q: EraseRequest, onProgress: Progress): Promise<EraseResult> {
  session ??= createSession(q, q.bytes, onProgress);
  session.catch(() => (session = null)); // si falla, se puede reintentar
  const s = await session;
  onProgress(0.85, 'Borrando…');
  const { data, width: w, height: h, own, others, grow, area } = q;
  const hole = dilate(others ? own.map((v, i) => v | others[i]!) : own, w, h, grow);

  const [lw, lh] = lowSize(w, h);
  const low = resizeRGB(data, w, h, lw, lh);
  const lhole = lowHole(hole, w, h, lw, lh);
  const input = new ort.Tensor('float32', modelInput(low, lhole, lw, lh), [1, 4, AI_SIDE, AI_SIDE]);
  const t0 = performance.now();
  const out = (await s.run({ [s.inputNames[0]!]: input }))[s.outputNames[0]!]!;
  const t1 = performance.now();
  takeOutput(low, lhole, lw, lh, out.data as Float32Array);
  input.dispose();
  out.dispose();
  onProgress(0.95, 'Recuperando el detalle…');
  matchColor(low, lhole, lw, lh);
  // Si la foto se achicó poco, el relleno ya tiene toda la definición.
  const twins = Math.max(w, h) > AI_SIDE * 1.15 ? findTwins(low, lhole, lw, lh) : null;
  const patch = upscale(data, hole, w, h, low, lw, lh, twins, area);
  featherPatch(patch, cropMask(own, w, area), area.w, area.h, grow);
  return { patch, modelMs: t1 - t0, detailMs: performance.now() - t1 };
}

self.onmessage = async (e: MessageEvent<ToEraser>) => {
  const { id, ...req } = e.data;
  const post = (m: FromEraser, transfer: Transferable[] = []) => self.postMessage(m, { transfer });
  try {
    const r = await erase(req, (fraction, label) => post({ id, type: 'progress', fraction, label }));
    post({ id, type: 'done', ...r }, [r.patch.buffer]);
  } catch (err) {
    post({ id, type: 'error', message: String((err as Error | null)?.message ?? err) });
  }
};
