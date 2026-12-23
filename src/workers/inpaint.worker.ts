// Web Worker del borrador mágico: corre PatchMatch fuera del hilo principal.
import { inpaintCore, type InpaintInput } from '@/lib/ai/patchmatch';

export type InpaintWorkerMessage =
  | { type: 'progress'; value: number }
  | { type: 'done'; result: Uint8ClampedArray }
  | { type: 'error'; message: string };

const post = (msg: InpaintWorkerMessage, transfer: Transferable[] = []): void =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

self.onmessage = async (e: MessageEvent<InpaintInput>) => {
  try {
    const result = await inpaintCore(e.data, { onProgress: (value) => post({ type: 'progress', value }) });
    post({ type: 'done', result }, [result.buffer]);
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
