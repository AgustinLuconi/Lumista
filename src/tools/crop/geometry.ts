import { clamp } from '@/core/util';
import type { Rect } from '@/core/types';

export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

/** Rectángulo más grande con esa proporción, centrado en otro. */
export function fitRatio(r: Rect, ratio: number): Rect {
  const w = Math.min(r.w, r.h * ratio);
  const h = w / ratio;
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

/** Mueve un borde o esquina. Con `ratio`, conserva la proporción; `bounds` es hasta dónde se puede llegar. */
export function dragCrop(
  r: Rect,
  k: CropHandle,
  dx: number,
  dy: number,
  ratio: number | null,
  bounds: Rect,
): Rect {
  const bx = bounds.x + bounds.w;
  const by = bounds.y + bounds.h;
  if (k === 'move')
    return {
      ...r,
      x: clamp(r.x + dx, bounds.x, Math.max(bounds.x, bx - r.w)),
      y: clamp(r.y + dy, bounds.y, Math.max(bounds.y, by - r.h)),
    };
  const MIN = 8;
  let x0 = r.x;
  let y0 = r.y;
  let x1 = r.x + r.w;
  let y1 = r.y + r.h;
  if (k.includes('w')) x0 = clamp(x0 + dx, bounds.x, x1 - MIN);
  if (k.includes('e')) x1 = clamp(x1 + dx, x0 + MIN, bx);
  if (k.includes('n')) y0 = clamp(y0 + dy, bounds.y, y1 - MIN);
  if (k.includes('s')) y1 = clamp(y1 + dy, y0 + MIN, by);
  if (!ratio) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  let w = x1 - x0;
  let h = y1 - y0;
  if (k === 'n' || k === 's') w = h * ratio;
  else if (k === 'e' || k === 'w') h = w / ratio;
  else if (w / h > ratio) w = h * ratio;
  else h = w / ratio;
  // Punto fijo: la esquina opuesta, o el centro del lado opuesto.
  const ax = k.includes('w') ? r.x + r.w : k.includes('e') ? r.x : r.x + r.w / 2;
  const ay = k.includes('n') ? r.y + r.h : k.includes('s') ? r.y : r.y + r.h / 2;
  const roomX = k.includes('w')
    ? ax - bounds.x
    : k.includes('e')
      ? bx - ax
      : 2 * Math.min(ax - bounds.x, bx - ax);
  const roomY = k.includes('n')
    ? ay - bounds.y
    : k.includes('s')
      ? by - ay
      : 2 * Math.min(ay - bounds.y, by - ay);
  const s = Math.min(1, roomX / w, roomY / h);
  w *= s;
  h *= s;
  return {
    x: k.includes('w') ? ax - w : k.includes('e') ? ax : ax - w / 2,
    y: k.includes('n') ? ay - h : k.includes('s') ? ay : ay - h / 2,
    w,
    h,
  };
}

/** Recorte más grande, centrado y con la misma proporción, que no deja esquinas vacías al enderezar. */
export function straightenRect(w: number, h: number, angle: number): Rect {
  const s = Math.abs(Math.sin(angle));
  const c = Math.abs(Math.cos(angle));
  const k = Math.min(w / (w * c + h * s), h / (w * s + h * c));
  return { x: (w - w * k) / 2, y: (h - h * k) / 2, w: w * k, h: h * k };
}
