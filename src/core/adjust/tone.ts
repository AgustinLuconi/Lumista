// Curvas y niveles: tablas de 256 valores por canal.
import type { CurvePoint, CurvesAdj, LevelsAdj, LevelsChannel } from './types';

/**
 * Curva suave que pasa por los puntos sin pasarse de largo (cúbica monótona de Fritsch-Carlson).
 * Antes del primer punto y después del último queda plana.
 */
export function curveFn(points: readonly CurvePoint[]): (x: number) => number {
  const p = [...points].sort((a, b) => a[0] - b[0]).filter((q, i, a) => i === 0 || q[0] > a[i - 1]![0]);
  const n = p.length;
  if (n === 0) return (x) => x;
  if (n === 1) return () => p[0]![1];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1]![1] - p[i]![1]) / (p[i + 1]![0] - p[i]![0]));
  const m = p.map((_, i) =>
    i === 0 ? d[0]! : i === n - 1 ? d[n - 2]! : d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2,
  );
  for (let i = 0; i < n - 1; i++) {
    const s = d[i]!;
    if (s === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const h = Math.hypot(m[i]! / s, m[i + 1]! / s);
    if (h > 3) {
      m[i] = (m[i]! * 3) / h;
      m[i + 1] = (m[i + 1]! * 3) / h;
    }
  }
  return (x) => {
    if (x <= p[0]![0]) return p[0]![1];
    if (x >= p[n - 1]![0]) return p[n - 1]![1];
    let i = 0;
    while (x > p[i + 1]![0]) i++;
    const [x0, y0] = p[i]!;
    const [x1, y1] = p[i + 1]!;
    const h = x1 - x0;
    const t = (x - x0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const y =
      (2 * t3 - 3 * t2 + 1) * y0 +
      (t3 - 2 * t2 + t) * h * m[i]! +
      (3 * t2 - 2 * t3) * y1 +
      (t3 - t2) * h * m[i + 1]!;
    return Math.min(255, Math.max(0, y));
  };
}

export function levelsFn(l: LevelsChannel): (x: number) => number {
  const span = Math.max(1, l.white - l.black);
  const inv = 1 / Math.min(9.99, Math.max(0.1, l.gamma));
  return (x) => {
    const t = Math.min(1, Math.max(0, (x - l.black) / span));
    return l.outBlack + (l.outWhite - l.outBlack) * (inv === 1 ? t : t ** inv);
  };
}

type Tables = readonly [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];

/** Primero cada canal y después el maestro, como en Photoshop. */
function tables(
  fns: readonly [(x: number) => number, (x: number) => number, (x: number) => number],
  master: (x: number) => number,
): Tables {
  const make = (f: (x: number) => number) => Uint8ClampedArray.from({ length: 256 }, (_, i) => master(f(i)));
  return [make(fns[0]), make(fns[1]), make(fns[2])];
}

export const curvesTables = (a: CurvesAdj): Tables =>
  tables([curveFn(a.r), curveFn(a.g), curveFn(a.b)], curveFn(a.rgb));
export const levelsTables = (a: LevelsAdj): Tables =>
  tables([levelsFn(a.r), levelsFn(a.g), levelsFn(a.b)], levelsFn(a.rgb));

export const isIdentity = (t: Tables): boolean => t.every((c) => c.every((v, i) => v === i));

export function applyTables(d: Uint8ClampedArray, [r, g, b]: Tables): void {
  for (let i = 0; i < d.length; i += 4) {
    d[i] = r[d[i]!]!;
    d[i + 1] = g[d[i + 1]!]!;
    d[i + 2] = b[d[i + 2]!]!;
  }
}
