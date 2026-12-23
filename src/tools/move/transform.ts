// Cuentas de mover, escalar y girar una caja. Puras: se prueban sin lienzo.
import { apply, invert, mul, rotation, scaling, translate } from '@/core/rect';
import type { Matrix } from '@/core/types';

/** Caja de w×h (tamaño original) centrada en (cx, cy), girada y escalada. */
export interface Box {
  w: number;
  h: number;
  cx: number;
  cy: number;
  angle: number;
  sx: number;
  sy: number;
}

/** De la caja local [0,w]×[0,h] al documento. */
export const boxMatrix = (b: Box): Matrix =>
  mul(translate(b.cx, b.cy), mul(rotation(b.angle), mul(scaling(b.sx, b.sy), translate(-b.w / 2, -b.h / 2))));

/** Lo que hay que aplicarle a los píxeles para pasar de una caja a otra. */
export const delta = (from: Box, to: Box): Matrix => mul(boxMatrix(to), invert(boxMatrix(from)));

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';
export const HANDLES: Record<Exclude<HandleId, 'rotate'>, readonly [number, number]> = {
  nw: [-1, -1],
  n: [0, -1],
  ne: [1, -1],
  e: [1, 0],
  se: [1, 1],
  s: [0, 1],
  sw: [-1, 1],
  w: [-1, 0],
};

export const handlePoint = (b: Box, hx: number, hy: number): [number, number] =>
  apply(boxMatrix(b), ((hx + 1) / 2) * b.w, ((hy + 1) / 2) * b.h);

/**
 * Escala arrastrando una manija hasta (x, y). El lado opuesto queda quieto (o el centro, con `center`).
 * En las esquinas, `keep` conserva la proporción.
 */
export function scaleTo(
  b: Box,
  h: Exclude<HandleId, 'rotate'>,
  x: number,
  y: number,
  opts: { keep: boolean; center: boolean },
): Box {
  const [hx, hy] = HANDLES[h];
  const fx = opts.center ? 0 : -hx;
  const fy = opts.center ? 0 : -hy;
  const [ax, ay] = handlePoint(b, fx, fy);
  // Vector del punto fijo al dedo, en los ejes de la caja.
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  const vx = (x - ax) * c + (y - ay) * s;
  const vy = -(x - ax) * s + (y - ay) * c;
  const span = opts.center ? 0.5 : 1;
  let sx = hx ? (vx * hx) / (b.w * span) : b.sx;
  let sy = hy ? (vy * hy) / (b.h * span) : b.sy;
  if (opts.keep) {
    if (hx && hy) {
      // Proyección sobre la diagonal: sigue al dedo sin saltos.
      const dx = b.w * b.sx * hx;
      const dy = b.h * b.sy * hy;
      const k = (vx * dx + vy * dy) / (span * (dx * dx + dy * dy) || 1);
      sx = b.sx * k;
      sy = b.sy * k;
    } else if (hx) sy = b.sy * (sx / b.sx);
    else sx = b.sx * (sy / b.sy);
  }
  const min = (v: number, n: number) => (Math.abs(v) * n < 1 ? ((v < 0 ? -1 : 1) * 1) / n : v);
  sx = min(sx, b.w);
  sy = min(sy, b.h);
  const ox = (-fx * sx * b.w) / 2;
  const oy = (-fy * sy * b.h) / 2;
  return { ...b, sx, sy, cx: ax + ox * c - oy * s, cy: ay + ox * s + oy * c };
}

/** Lleva un ángulo a los múltiplos de 45° si está muy cerca (o de 15° con Shift). */
export function snapAngle(a: number, shift: boolean): number {
  const step = shift ? Math.PI / 12 : Math.PI / 4;
  const n = Math.round(a / step) * step;
  return shift || Math.abs(a - n) < 0.035 ? n : a;
}

/** Imán: corre una coordenada si alguno de los puntos queda cerca de una guía. */
export function snap1D(
  points: readonly number[],
  guides: readonly number[],
  tol: number,
): { d: number; at: number | null } {
  let best = { d: 0, at: null as number | null };
  let min = tol;
  for (const p of points)
    for (const g of guides)
      if (Math.abs(g - p) < min) {
        min = Math.abs(g - p);
        best = { d: g - p, at: g };
      }
  return best;
}
