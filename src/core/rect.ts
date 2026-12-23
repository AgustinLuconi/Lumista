import type { Matrix, Rect } from './types';

export const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
export const isEmpty = (r: Rect | null | undefined): boolean => !r || r.w <= 0 || r.h <= 0;

export function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x),
    h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y),
  };
}

export function union(a: Rect | null, b: Rect | null): Rect {
  if (!a || isEmpty(a)) return b ?? rect(0, 0, 0, 0);
  if (!b || isEmpty(b)) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Agranda a coordenadas enteras (múltiplos de `step`). */
export function roundOut(r: Rect, step = 1): Rect {
  const x = Math.floor(r.x / step) * step;
  const y = Math.floor(r.y / step) * step;
  return { x, y, w: Math.ceil((r.x + r.w) / step) * step - x, h: Math.ceil((r.y + r.h) / step) * step - y };
}

export const inflate = (r: Rect, n: number): Rect => ({
  x: r.x - n,
  y: r.y - n,
  w: r.w + 2 * n,
  h: r.h + 2 * n,
});
export const contains = (a: Rect, b: Rect): boolean =>
  b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

// ---------- matrices ----------

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** m · n (primero se aplica n). */
export function mul(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

export const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

export const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];

/** Escala y rota alrededor de un punto. */
export function around(cx: number, cy: number, m: Matrix): Matrix {
  return mul(translate(cx, cy), mul(m, translate(-cx, -cy)));
}

export const rotation = (a: number): Matrix => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
export const scaling = (sx: number, sy = sx): Matrix => [sx, 0, 0, sy, 0, 0];

/** Rectángulo que contiene al transformado. */
export function mapRect(m: Matrix, r: Rect): Rect {
  const p = [
    apply(m, r.x, r.y),
    apply(m, r.x + r.w, r.y),
    apply(m, r.x, r.y + r.h),
    apply(m, r.x + r.w, r.y + r.h),
  ];
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Factor de escala promedio (para elegir el nivel de detalle). */
export const scaleOf = (m: Matrix): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
