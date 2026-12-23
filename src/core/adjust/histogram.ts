// Histograma y ajustes automáticos.
import { FLAT_LEVELS, basic } from './defaults';
import type { BasicAdj, CurveChannel, LevelsChannel } from './types';

/** Cantidad de píxeles por valor. `rgb` es la suma de los tres canales; `y`, la luminosidad. */
export type Histogram = Readonly<Record<CurveChannel | 'y', Float32Array>>;

export function histogram(d: Uint8ClampedArray): Histogram {
  const r = new Float32Array(256);
  const g = new Float32Array(256);
  const b = new Float32Array(256);
  const y = new Float32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]! / 255;
    if (!a) continue;
    r[d[i]!]! += a;
    g[d[i + 1]!]! += a;
    b[d[i + 2]!]! += a;
    y[Math.round(0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!)]! += a;
  }
  return { r, g, b, y, rgb: r.map((v, i) => v + g[i]! + b[i]!) };
}

/** Valor por debajo del cual queda la fracción `f` de los píxeles. */
export function percentile(h: Float32Array, f: number): number {
  const total = h.reduce((s, v) => s + v, 0);
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += h[i]!;
    if (acc > total * f) return i;
  }
  return 255;
}

/** Niveles automáticos de un canal: estira el rango usado y acerca el medio a un gris medio. */
export function autoLevels(h: Float32Array): LevelsChannel {
  const black = percentile(h, 0.002);
  const white = percentile(h, 0.998);
  // Vacío o de un solo color: no hay nada para estirar.
  if (white - black < 8) return FLAT_LEVELS;
  const mid = (percentile(h, 0.5) - black) / (white - black);
  const g = mid > 0 && mid < 1 ? Math.log(mid) / Math.log(0.46) : 1;
  // A mitad de camino, para no cambiar el clima de la foto.
  const gamma = Math.round(Math.min(1.5, Math.max(0.75, 1 + (g - 1) / 2)) * 100) / 100;
  return { ...FLAT_LEVELS, black, white, gamma };
}

/** Luz y color automático. */
export function autoBasic(h: Histogram): BasicAdj {
  const lo = percentile(h.y, 0.01);
  const hi = percentile(h.y, 0.99);
  if (hi - lo < 8) return basic();
  const lim = (v: number, a: number, b: number) => Math.round(Math.min(b, Math.max(a, v)));
  const mid = Math.min(0.98, Math.max(0.02, percentile(h.y, 0.5) / 255));
  return basic({
    brightness: lim((-Math.log2(Math.log(0.46) / Math.log(mid)) / 0.8) * 50, -30, 45),
    contrast: lim((215 - (hi - lo)) / 3, 4, 40),
    shadows: percentile(h.y, 0.15) < 30 ? 20 : 0,
    highlights: hi > 248 ? -20 : 0,
    vibrance: 15,
  });
}
