// Busca de qué lugar cercano conviene copiar la textura para tapar una zona: compara el contorno
// (que coincida con lo que rodea a la mancha) y lo de adentro (que sea liso y del mismo grano).
import { KNOWN } from './membrane';

export interface PatchImage {
  w: number;
  h: number;
  /** RGB intercalado, 0..255. */
  rgb: Float32Array;
  /** Solo los píxeles KNOWN sirven de origen. */
  kind: Uint8Array;
  /** Grano: diferencia con el promedio de los vecinos, al cuadrado. */
  grain: Float32Array;
}

export interface Offset {
  dx: number;
  dy: number;
  cost: number;
}

const luma = (a: Float32Array, i: number) =>
  0.299 * a[i * 3]! + 0.587 * a[i * 3 + 1]! + 0.114 * a[i * 3 + 2]!;

export function grainMap(rgb: Float32Array, w: number, h: number): Float32Array {
  const l = new Float32Array(w * h);
  for (let i = 0; i < l.length; i++) l[i] = luma(rgb, i);
  const out = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let i = y * w + 1, e = i + w - 2; i < e; i++) {
      const d = l[i]! - (l[i - 1]! + l[i + 1]! + l[i - w]! + l[i + w]!) / 4;
      out[i] = d * d;
    }
  return out;
}

/** Hasta `max` elementos repartidos parejo. */
function pick(list: Int32Array, max: number): Int32Array {
  if (list.length <= max) return list;
  // El salto áureo evita que el muestreo caiga siempre en las mismas columnas.
  const out = new Int32Array(max);
  for (let i = 0; i < max; i++)
    out[i] = list[Math.floor((((i * 0.6180339887) % 1) + i) * (list.length / (max + 1)))]!;
  return out;
}

class Matcher {
  private n: number;
  /** Cuántos del contorno están pegados al hueco (vienen primero): con esos se mide lo liso. */
  private m: number;
  private xs: Float32Array;
  private ys: Float32Array;
  /** Mínimos cuadrados del plano sobre el contorno: es la misma geometría para todos los candidatos. */
  private inv: number[];
  private ringNoise: number;
  private ringGrain: number;

  constructor(
    private im: PatchImage,
    private ring: Int32Array,
    private inner: Int32Array,
    private cx: number,
    private cy: number,
    private reach: number,
  ) {
    this.n = ring.length;
    this.m = Math.max(Math.min(8, this.n), this.n >> 1);
    this.xs = new Float32Array(this.n);
    this.ys = new Float32Array(this.n);
    let [sx, sy, sxx, sxy, syy] = [0, 0, 0, 0, 0];
    for (let i = 0; i < this.m; i++) {
      const x = (this.xs[i] = (ring[i]! % im.w) - cx);
      const y = (this.ys[i] = Math.floor(ring[i]! / im.w) - cy);
      sx += x;
      sy += y;
      sxx += x * x;
      sxy += x * y;
      syy += y * y;
    }
    const n = this.m;
    const c00 = sxx * syy - sxy * sxy;
    const c01 = sxy * sy - sx * syy;
    const c02 = sx * sxy - sxx * sy;
    const det = n * c00 + sx * c01 + sy * c02 || 1;
    this.inv = [c00, c01, c02, n * syy - sy * sy, sx * sy - n * sxy, n * sxx - sx * sx].map((v) => v / det);
    const p = this.plane(0);
    let e = 0;
    let g = 0;
    for (let i = 0; i < n; i++) {
      const d = luma(im.rgb, ring[i]!) - p[0] - p[1] * this.xs[i]! - p[2] * this.ys[i]!;
      e += Math.min(d * d, 900);
      g += Math.min(im.grain[ring[i]!]!, 900);
    }
    this.ringNoise = e / n;
    this.ringGrain = Math.sqrt(g / n);
  }

  private plane(o: number): [number, number, number] {
    let [a, b, c] = [0, 0, 0];
    for (let i = 0; i < this.m; i++) {
      const l = luma(this.im.rgb, this.ring[i]! + o);
      a += l;
      b += l * this.xs[i]!;
      c += l * this.ys[i]!;
    }
    const m = this.inv;
    return [
      m[0]! * a + m[1]! * b + m[2]! * c,
      m[1]! * a + m[3]! * b + m[4]! * c,
      m[2]! * a + m[4]! * b + m[5]! * c,
    ];
  }

  cost(dx: number, dy: number, best: number): number {
    const { w, rgb, kind, grain } = this.im;
    const { ring, inner, n } = this;
    const o = dy * w + dx;
    for (let i = 0; i < inner.length; i++) if (kind[inner[i]! + o] !== KNOWN) return Infinity;
    for (let i = 0; i < n; i++) if (kind[ring[i]! + o] !== KNOWN) return Infinity;
    const mean = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const p = ring[i]! * 3;
      for (let c = 0; c < 3; c++) mean[c]! += rgb[p + c]! - rgb[p + o * 3 + c]!;
    }
    let tone = 0;
    for (let c = 0; c < 3; c++) {
      mean[c]! /= n;
      tone += mean[c]! ** 2;
    }
    let edge = 0;
    for (let i = 0; i < n; i++) {
      const p = ring[i]! * 3;
      let e = 0;
      for (let c = 0; c < 3; c++) e += (rgb[p + c]! - rgb[p + o * 3 + c]! - mean[c]!) ** 2;
      // El contorno viene de adentro hacia afuera: lo pegado al hueco pesa el triple.
      edge += Math.min(e, 12000) * (1.5 - i / n);
    }
    // El tono lo corrige la membrana: pesa poco. La distancia desempata a favor de lo cercano.
    let cost = edge / n / 3 + tone * 0.02 + ((dx * dx + dy * dy) / (this.reach * this.reach)) * 3;
    if (cost >= best) return Infinity;
    const p = this.plane(o);
    let e = 0;
    let g = 0;
    for (let i = 0; i < inner.length; i++) {
      const q = inner[i]!;
      const x = q % w;
      const d = luma(rgb, q + o) - p[0] - p[1] * (x - this.cx) - p[2] * ((q - x) / w - this.cy);
      e += d * d;
      g += grain[q + o]!;
    }
    // Lo de adentro no puede traer otra mancha ni ser más liso o más rugoso que el contorno.
    cost += 0.7 * Math.max(0, e / inner.length - 1.2 * this.ringNoise);
    cost += 2 * (Math.sqrt(g / inner.length) - this.ringGrain) ** 2;
    return cost;
  }
}

/**
 * Mejor desplazamiento para copiar sobre `hole` (índices). `ring` son los píxeles que lo rodean.
 * null si no hay ningún lugar que entre completo.
 */
export function findPatch(im: PatchImage, hole: Int32Array, ring: Int32Array, reach: number): Offset | null {
  if (!hole.length || ring.length < 3) return null;
  const { w, h, kind } = im;
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (const list of [hole, ring])
    for (const i of list) {
      const x = i % w;
      const y = (i - x) / w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  // Con estos límites el índice desplazado nunca se sale de la imagen.
  const lx = Math.max(-reach, -x0);
  const hx = Math.min(reach, w - 1 - x1);
  const ly = Math.max(-reach, -y0);
  const hy = Math.min(reach, h - 1 - y1);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const quick = new Matcher(im, pick(ring, 90), pick(hole, 60), cx, cy, reach);
  const fine = new Matcher(im, pick(ring, 500), pick(hole, 400), cx, cy, reach);

  const step = Math.max(1, Math.round(reach / 28));
  const keep = 12;
  const top: Offset[] = [];
  const offer = (dx: number, dy: number) => {
    const cost = quick.cost(dx, dy, top.length < keep ? Infinity : top[top.length - 1]!.cost);
    if (cost === Infinity) return;
    // Un solo representante por vecindario, para no gastar los lugares en variantes del mismo.
    const near = top.findIndex((t) => Math.abs(t.dx - dx) <= step && Math.abs(t.dy - dy) <= step);
    if (near >= 0) {
      if (top[near]!.cost <= cost) return;
      top.splice(near, 1);
    }
    const at = top.findIndex((t) => t.cost > cost);
    top.splice(at < 0 ? top.length : at, 0, { dx, dy, cost });
    if (top.length > keep) top.pop();
  };
  for (let dy = Math.ceil(ly / step) * step; dy <= hy; dy += step)
    for (let dx = Math.ceil(lx / step) * step; dx <= hx; dx += step) offer(dx, dy);

  const fits = (dx: number, dy: number) => {
    const o = dy * w + dx;
    for (let i = 0; i < hole.length; i++) if (kind[hole[i]! + o] !== KNOWN) return false;
    return true;
  };
  let best: Offset | null = null;
  for (const t of top) {
    let cur: Offset = { ...t, cost: fine.cost(t.dx, t.dy, Infinity) };
    for (let s = Math.max(1, step >> 1); ; s >>= 1) {
      for (let moved = true, k = 0; moved && k < 6; k++) {
        moved = false;
        const { dx, dy } = cur;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const [X, Y] = [dx + i * s, dy + j * s];
            if ((!i && !j) || X < lx || X > hx || Y < ly || Y > hy) continue;
            const cost = fine.cost(X, Y, cur.cost);
            if (cost < cur.cost && fits(X, Y)) {
              cur = { dx: X, dy: Y, cost };
              moved = true;
            }
          }
      }
      if (s <= 1) break;
    }
    if (cur.cost < (best?.cost ?? Infinity) && fits(cur.dx, cur.dy)) best = cur;
  }
  return best;
}
