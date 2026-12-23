// Web Worker del corrector: zonas grandes, fuera del hilo principal.
import { heal, type HealInput } from '@/tools/retouch/heal-core';

self.onmessage = (e: MessageEvent<HealInput>) => {
  const out = heal(e.data);
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(out, [out.buffer]);
};
