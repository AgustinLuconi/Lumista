// Selección: una máscara del tamaño del documento (0..255), inmutable, más el rectángulo que la contiene.
import type { Rect } from './types';
import { intersect, isEmpty, rect, roundOut } from './rect';
import { createCanvas, ctx2d } from './util';

export interface Selection {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8Array;
  /** Zona con algo seleccionado. */
  readonly bounds: Rect;
}

export type SelectMode = 'new' | 'add' | 'subtract' | 'intersect';

/** Arma la selección (null si quedó vacía). `hint` limita dónde buscar los bordes. */
export function fromMask(data: Uint8Array, w: number, h: number, hint?: Rect): Selection | null {
  const r = hint ? intersect(roundOut(hint), rect(0, 0, w, h)) : rect(0, 0, w, h);
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = r.y; y < r.y + r.h; y++) {
    const o = y * w;
    let first = -1;
    for (let x = r.x; x < r.x + r.w; x++)
      if (data[o + x]) {
        first = x;
        break;
      }
    if (first < 0) continue;
    let last = first;
    for (let x = r.x + r.w - 1; x > first; x--)
      if (data[o + x]) {
        last = x;
        break;
      }
    if (first < x0) x0 = first;
    if (last > x1) x1 = last;
    if (y < y0) y0 = y;
    y1 = y;
  }
  return x1 < 0 ? null : { w, h, data, bounds: rect(x0, y0, x1 - x0 + 1, y1 - y0 + 1) };
}

export function selectAll(w: number, h: number): Selection {
  return { w, h, data: new Uint8Array(w * h).fill(255), bounds: rect(0, 0, w, h) };
}

export function invertSelection(s: Selection): Selection | null {
  const out = new Uint8Array(s.data.length);
  for (let i = 0; i < out.length; i++) out[i] = 255 - s.data[i]!;
  return fromMask(out, s.w, s.h);
}

/** Combina la selección actual con una nueva según el modo. */
export function combine(prev: Selection | null, next: Selection | null, mode: SelectMode): Selection | null {
  if (mode === 'new') return next;
  if (!prev) return mode === 'add' ? next : null;
  if (!next) return mode === 'intersect' ? null : prev;
  const { w, h } = prev;
  const a = prev.data;
  const b = next.data;
  if (mode === 'intersect') {
    const r = intersect(prev.bounds, next.bounds);
    if (isEmpty(r)) return null;
    const out = new Uint8Array(w * h);
    for (let y = r.y; y < r.y + r.h; y++)
      for (let i = y * w + r.x, e = i + r.w; i < e; i++) out[i] = Math.min(a[i]!, b[i]!);
    return fromMask(out, w, h, r);
  }
  const out = a.slice();
  const r = next.bounds;
  for (let y = r.y; y < r.y + r.h; y++)
    for (let i = y * w + r.x, e = i + r.w; i < e; i++)
      out[i] = mode === 'add' ? Math.max(a[i]!, b[i]!) : Math.min(a[i]!, 255 - b[i]!);
  return fromMask(out, w, h);
}

/** Desenfoque de caja, tres pasadas (casi gaussiano), en el lugar y solo dentro de `r`. */
function boxBlur(data: Uint8Array, w: number, r: Rect, radius: number): void {
  const n = Math.max(1, Math.round(radius));
  const size = 2 * n + 1;
  const line = new Uint8Array(Math.max(r.w, r.h));
  const pass = (start: number, step: number, len: number) => {
    for (let i = 0; i < len; i++) line[i] = data[start + i * step]!;
    let sum = 0;
    for (let i = -n; i <= n; i++) sum += line[Math.min(len - 1, Math.max(0, i))]!;
    for (let i = 0; i < len; i++) {
      data[start + i * step] = Math.round(sum / size);
      sum += line[Math.min(len - 1, i + n + 1)]! - line[Math.max(0, i - n)]!;
    }
  };
  for (let k = 0; k < 3; k++) {
    for (let y = r.y; y < r.y + r.h; y++) pass(y * w + r.x, 1, r.w);
    for (let x = r.x; x < r.x + r.w; x++) pass(r.y * w + x, w, r.h);
  }
}

const grown = (s: Selection, n: number): Rect =>
  intersect(
    rect(s.bounds.x - n, s.bounds.y - n, s.bounds.w + 2 * n, s.bounds.h + 2 * n),
    rect(0, 0, s.w, s.h),
  );

/** Suaviza el borde. */
export function feather(s: Selection, radius: number): Selection | null {
  if (radius <= 0) return s;
  const r = grown(s, Math.ceil(radius * 2) + 2);
  const out = s.data.slice();
  boxBlur(out, s.w, r, radius / 1.7);
  return fromMask(out, s.w, s.h, r);
}

/** Agranda (n > 0) o achica (n < 0) la selección n píxeles, con esquinas redondeadas. */
export function grow(s: Selection, n: number): Selection | null {
  const k = Math.round(Math.abs(n));
  if (!k) return s;
  const { w, h } = s;
  const r = grown(s, n > 0 ? k : 1);
  const inv = n < 0;
  const src = s.data;
  // Distancia al cuadrado al borde, exacta y en tiempo lineal (Felzenszwalb).
  const INF = 1e9;
  const d = new Float32Array(r.w * r.h);
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const on = src[(y + r.y) * w + x + r.x]! > 127;
      d[y * r.w + x] = on !== inv ? 0 : INF;
    }
  const m = Math.max(r.w, r.h);
  const f = new Float32Array(m);
  const v = new Int32Array(m);
  const z = new Float32Array(m + 1);
  const edt = (start: number, step: number, len: number) => {
    for (let i = 0; i < len; i++) f[i] = d[start + i * step]!;
    let c = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let t = (f[q]! + q * q - (f[v[c]!]! + v[c]! * v[c]!)) / (2 * q - 2 * v[c]!);
      while (t <= z[c]!) {
        c--;
        t = (f[q]! + q * q - (f[v[c]!]! + v[c]! * v[c]!)) / (2 * q - 2 * v[c]!);
      }
      c++;
      v[c] = q;
      z[c] = t;
      z[c + 1] = INF;
    }
    c = 0;
    for (let q = 0; q < len; q++) {
      while (z[c + 1]! < q) c++;
      d[start + q * step] = (q - v[c]!) ** 2 + f[v[c]!]!;
    }
  };
  for (let x = 0; x < r.w; x++) edt(x, r.w, r.h);
  for (let y = 0; y < r.h; y++) edt(y * r.w, 1, r.w);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const t = Math.min(1, Math.max(0, k + 0.5 - Math.sqrt(d[y * r.w + x]!)));
      out[(y + r.y) * w + x + r.x] = Math.round((inv ? 1 - t : t) * 255);
    }
  return fromMask(out, w, h, r);
}

/** Rasteriza un trazado (con bordes suavizados) a selección. `r` es la zona que ocupa. */
export function fromPath(
  w: number,
  h: number,
  r: Rect,
  draw: (g: CanvasRenderingContext2D) => void,
): Selection | null {
  const b = intersect(roundOut(rect(r.x - 1, r.y - 1, r.w + 2, r.h + 2)), rect(0, 0, w, h));
  if (isEmpty(b)) return null;
  const g = ctx2d(createCanvas(b.w, b.h), true);
  g.translate(-b.x, -b.y);
  g.fillStyle = '#fff';
  draw(g);
  const px = g.getImageData(0, 0, b.w, b.h).data;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) out[(y + b.y) * w + x + b.x] = px[(y * b.w + x) * 4 + 3]!;
  return fromMask(out, w, h, b);
}

/** Convierte un canvas gris (blanco = seleccionado) o con alfa, estirado al documento, en selección. */
export function fromCanvas(
  src: HTMLCanvasElement,
  w: number,
  h: number,
  use: 'gray' | 'alpha',
): Selection | null {
  const g = ctx2d(createCanvas(w, h), true);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h);
  const k = use === 'gray' ? 0 : 3;
  for (let i = 0; i < out.length; i++) {
    const v = px[i * 4 + k]!;
    out[i] = v < 8 ? 0 : v > 247 ? 255 : v;
  }
  return fromMask(out, w, h);
}

/** Zona de la selección como canvas blanco con alfa (para recortar con destination-in). */
export function selectionCanvas(s: Selection, r: Rect): HTMLCanvasElement {
  const c = createCanvas(r.w, r.h);
  const img = new ImageData(c.width, c.height);
  const d = img.data;
  const i = intersect(r, s.bounds);
  for (let y = i.y; y < i.y + i.h; y++)
    for (let x = i.x; x < i.x + i.w; x++) {
      const o = ((y - r.y) * c.width + x - r.x) * 4;
      d[o] = d[o + 1] = d[o + 2] = 255;
      d[o + 3] = s.data[y * s.w + x]!;
    }
  ctx2d(c, true).putImageData(img, 0, 0);
  return c;
}
