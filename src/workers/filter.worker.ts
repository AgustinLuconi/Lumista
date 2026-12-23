// Corre los filtros fuera del hilo principal.
import { runFilter, type FilterParams, type Placement } from '@/core/adjust/filters';

export interface FilterJob {
  id: number;
  data: Uint8ClampedArray<ArrayBuffer>;
  w: number;
  h: number;
  params: FilterParams;
  at: Placement;
}
export interface FilterDone {
  id: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

self.onmessage = (e: MessageEvent<FilterJob>) => {
  const { id, data, w, h, params, at } = e.data;
  const out: FilterDone = { id, data: runFilter(data, w, h, params, at) };
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(out, [out.data.buffer]);
};
