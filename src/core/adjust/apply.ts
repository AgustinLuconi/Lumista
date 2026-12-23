// Aplica un ajuste a píxeles RGBA (no premultiplicados), en el lugar.
import { basicFn } from './basic';
import { bwFn, hslFn } from './hsl';
import { lutFn } from './lut';
import { applyTables, curvesTables, isIdentity, levelsTables } from './tone';
import type { Adjustment } from './types';

/** Función compilada: tablas ya calculadas, lista para correr sobre cualquier zona. */
export type PixelFn = (data: Uint8ClampedArray) => void;

const cache = new WeakMap<Adjustment, PixelFn>();
const nothing: PixelFn = () => {};

export function compileAdjustment(adj: Adjustment): PixelFn {
  let fn = cache.get(adj);
  if (!fn) cache.set(adj, (fn = build(adj)));
  return fn;
}

function build(adj: Adjustment): PixelFn {
  switch (adj.kind) {
    case 'invert':
      return (d) => {
        for (let i = 0; i < d.length; i += 4) {
          d[i] = 255 - d[i]!;
          d[i + 1] = 255 - d[i + 1]!;
          d[i + 2] = 255 - d[i + 2]!;
        }
      };
    case 'curves':
    case 'levels': {
      const t = adj.kind === 'curves' ? curvesTables(adj) : levelsTables(adj);
      return isIdentity(t) ? nothing : (d) => applyTables(d, t);
    }
    case 'hsl':
      return hslFn(adj) ?? nothing;
    case 'basic':
      return basicFn(adj) ?? nothing;
    case 'lut':
      return lutFn(adj) ?? nothing;
    case 'bw':
      return bwFn(adj);
  }
}

export function applyAdjustment(data: Uint8ClampedArray, adj: Adjustment): void {
  compileAdjustment(adj)(data);
}
