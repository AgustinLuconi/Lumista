// Filtros que miran los píxeles vecinos (cambian la capa). Funciones puras: las corre un worker.

export type FilterParams =
  | { kind: 'blur'; radius: number }
  | { kind: 'sharpen'; amount: number; radius: number; threshold: number }
  | { kind: 'denoise'; strength: number; color: number }
  | { kind: 'grain'; amount: number; size: number; color: boolean }
  | { kind: 'pixelate'; size: number };
export type FilterKind = FilterParams['kind'];

/** Dónde está el pedazo dentro del documento: x, y del documento por `scale`. Da continuidad entre pedazos. */
export interface Placement {
  x: number;
  y: number;
  /** Menor que 1 si la imagen viene achicada (vista previa). */
  scale: number;
}

/** Píxeles de alrededor que hacen falta para calcular bien una zona (a tamaño real). */
export function filterMargin(p: FilterParams): number {
  switch (p.kind) {
    case 'blur':
    case 'sharpen':
      return Math.ceil(p.radius * 3) + 2;
    case 'denoise':
      return 16;
    case 'grain':
      return 0;
    case 'pixelate':
      return Math.ceil(p.size);
  }
}

/** true si con estos valores el filtro no cambia nada. */
export function filterIsNeutral(p: FilterParams): boolean {
  switch (p.kind) {
    case 'blur':
      return p.radius <= 0;
    case 'sharpen':
    case 'grain':
      return p.amount <= 0;
    case 'denoise':
      return p.strength <= 0 && p.color <= 0;
    case 'pixelate':
      return p.size <= 1;
  }
}

/** Aplica el filtro a píxeles RGBA y devuelve otros nuevos. */
export function runFilter(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  p: FilterParams,
  at: Placement = { x: 0, y: 0, scale: 1 },
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(d);
  if (filterIsNeutral(p)) return out;
  switch (p.kind) {
    case 'blur':
      blurRGBA(out, w, h, p.radius * at.scale);
      break;
    case 'sharpen':
      sharpen(out, w, h, p.amount / 100, p.radius * at.scale, p.threshold);
      break;
    case 'denoise':
      denoise(out, w, h, p.strength / 100, p.color / 100);
      break;
    case 'grain':
      grain(out, w, h, p, at);
      break;
    case 'pixelate':
      pixelate(out, w, h, Math.max(1, p.size * at.scale), at);
  }
  return out;
}

// ---------- desenfoque ----------

/** Desenfoque gaussiano de un plano, en el lugar. Los bordes se extienden. */
export function gaussian(a: Float32Array, w: number, h: number, sigma: number): void {
  if (sigma < 0.2) return;
  const line = new Float32Array(Math.max(w, h));
  if (sigma <= 2.5) {
    const n = Math.ceil(sigma * 3);
    const k = Float32Array.from({ length: n + 1 }, (_, i) => Math.exp((-i * i) / (2 * sigma * sigma)));
    const sum = k.reduce((s, v, i) => s + (i ? 2 * v : v), 0);
    for (let i = 0; i <= n; i++) k[i]! /= sum;
    const pass = (o: number, step: number, len: number) => {
      for (let i = 0; i < len; i++) line[i] = a[o + i * step]!;
      for (let i = 0; i < len; i++) {
        let s = line[i]! * k[0]!;
        for (let j = 1; j <= n; j++)
          s += (line[i - j < 0 ? 0 : i - j]! + line[i + j >= len ? len - 1 : i + j]!) * k[j]!;
        a[o + i * step] = s;
      }
    };
    for (let y = 0; y < h; y++) pass(y * w, 1, w);
    for (let x = 0; x < w; x++) pass(x, w, h);
    return;
  }
  // Tres promedios seguidos equivalen, a la vista, a una campana de Gauss, y cuestan lo mismo con cualquier radio.
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let lo = Math.floor(ideal);
  if (lo % 2 === 0) lo--;
  const m = Math.round((12 * sigma * sigma - 3 * lo * lo - 12 * lo - 9) / (-4 * lo - 4));
  const radii = [0, 1, 2].map((i) => ((i < m ? lo : lo + 2) - 1) / 2);
  const pass = (o: number, step: number, len: number, r: number) => {
    for (let i = 0; i < len; i++) line[i] = a[o + i * step]!;
    const last = len - 1;
    let s = 0;
    for (let i = -r; i <= r; i++) s += line[i < 0 ? 0 : i > last ? last : i]!;
    const q = 1 / (2 * r + 1);
    for (let i = 0; i < len; i++) {
      a[o + i * step] = s * q;
      s += line[i + r + 1 > last ? last : i + r + 1]! - line[i - r < 0 ? 0 : i - r]!;
    }
  };
  for (const r of radii) for (let y = 0; y < h; y++) pass(y * w, 1, w, r);
  for (const r of radii) for (let x = 0; x < w; x++) pass(x, w, h, r);
}

function blurRGBA(d: Uint8ClampedArray, w: number, h: number, sigma: number): void {
  const n = w * h;
  const alpha = new Float32Array(n);
  let opaque = true;
  for (let i = 0; i < n; i++) {
    const a = (alpha[i] = d[i * 4 + 3]!);
    if (a !== 255) opaque = false;
  }
  const src = opaque ? null : alpha.slice();
  if (!opaque) gaussian(alpha, w, h, sigma);
  const plane = new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    // Con transparencia, cada color pesa según cuánto se ve: así no aparecen bordes oscuros.
    for (let i = 0; i < n; i++) plane[i] = d[i * 4 + c]! * (src ? src[i]! : 1);
    gaussian(plane, w, h, sigma);
    for (let i = 0; i < n; i++)
      d[i * 4 + c] = src ? (alpha[i]! > 0.01 ? plane[i]! / alpha[i]! : 0) : plane[i]!;
  }
  if (src) for (let i = 0; i < n; i++) d[i * 4 + 3] = alpha[i]!;
}

// ---------- enfoque ----------

const luma = (d: Uint8ClampedArray, i: number): number =>
  0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;

/** Máscara de enfoque sobre la luz (no sobre el color, para no crear bordes de colores). */
function sharpen(d: Uint8ClampedArray, w: number, h: number, k: number, sigma: number, thr: number): void {
  const n = w * h;
  const y = new Float32Array(n);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    a[i] = d[i * 4 + 3]! / 255;
    y[i] = luma(d, i * 4) * a[i]!;
  }
  gaussian(y, w, h, sigma);
  gaussian(a, w, h, sigma);
  for (let i = 0; i < n; i++) {
    if (a[i]! < 0.004) continue;
    const o = i * 4;
    let v = luma(d, o) - y[i]! / a[i]!;
    // Las diferencias chicas (ruido, piel) entran de a poco.
    if (thr > 0) {
      const m = Math.abs(v);
      v *= m <= thr ? 0 : Math.min(1, (m - thr) / thr);
    }
    v = Math.max(-90, Math.min(90, v * k));
    d[o]! += v;
    d[o + 1]! += v;
    d[o + 2]! += v;
  }
}

// ---------- ruido ----------

/** Promedio en una ventana cuadrada (en los bordes, solo con lo que hay). */
function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const t = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let x = 0; x < Math.min(r, w); x++) s += src[o + x]!;
    for (let x = 0; x < w; x++) {
      if (x + r < w) s += src[o + x + r]!;
      if (x - r - 1 >= 0) s -= src[o + x - r - 1]!;
      t[o + x] = s / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
    }
  }
  const col = new Float32Array(w);
  for (let y = 0; y < Math.min(r, h); y++) for (let x = 0; x < w; x++) col[x]! += t[y * w + x]!;
  for (let y = 0; y < h; y++) {
    const q = 1 / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1);
    const add = y + r < h ? (y + r) * w : -1;
    const sub = y - r - 1 >= 0 ? (y - r - 1) * w : -1;
    for (let x = 0; x < w; x++) {
      if (add >= 0) col[x]! += t[add + x]!;
      if (sub >= 0) col[x]! -= t[sub + x]!;
      out[y * w + x] = col[x]! * q;
    }
  }
  return out;
}

/** Medias no locales sobre la luz: promedia solo con los vecinos cuya textura se parece. */
function nlm(y: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const n = w * h;
  const sum = Float32Array.from(y);
  const weight = new Float32Array(n).fill(1);
  const diff = new Float32Array(n);
  const R = 3;
  const bias = 2 * sigma * sigma;
  const inv = 1 / (0.5 * sigma * sigma + 0.5);
  for (let dy = 0; dy <= R; dy++)
    for (let dx = dy ? -R : 1; dx <= R; dx++) {
      const x0 = Math.max(0, -dx);
      const x1 = Math.min(w, w - dx);
      const y1 = h - dy;
      const off = dy * w + dx;
      diff.fill(0);
      for (let j = 0; j < y1; j++)
        for (let i = j * w + x0, e = j * w + x1; i < e; i++) {
          const q = y[i]! - y[i + off]!;
          diff[i] = q * q;
        }
      const m = boxMean(diff, w, h, 2);
      for (let j = 0; j < y1; j++)
        for (let i = j * w + x0, e = j * w + x1; i < e; i++) {
          const t = (m[i]! - bias) * inv;
          if (t > 6) continue;
          // 1/(1+t+t²/2+t³/6) se parece a exp(-t) y es más rápida.
          const k = t <= 0 ? 1 : 1 / (1 + t * (1 + t * (0.5 + t * 0.16667)));
          sum[i]! += k * y[i + off]!;
          weight[i]! += k;
          sum[i + off]! += k * y[i]!;
          weight[i + off]! += k;
        }
    }
  for (let i = 0; i < n; i++) sum[i]! /= weight[i]!;
  return sum;
}

function denoise(d: Uint8ClampedArray, w: number, h: number, light: number, color: number): void {
  const n = w * h;
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = luma(d, i * 4);
  const y2 = light > 0 ? nlm(y, w, h, 1 + light * 17) : y;
  if (color <= 0) {
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) d[i * 4 + c]! += y2[i]! - y[i]!;
    return;
  }
  // El color se suaviza siguiendo los bordes de la luz (filtro guiado).
  const r = 5;
  const eps = 40 + color * 260;
  const mi = boxMean(y2, w, h, r);
  const sq = boxMean(
    y2.map((v) => v * v),
    w,
    h,
    r,
  );
  const smooth = (p: Float32Array): Float32Array => {
    const mp = boxMean(p, w, h, r);
    const a = boxMean(
      p.map((v, i) => v * y2[i]!),
      w,
      h,
      r,
    );
    const b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      a[i] = (a[i]! - mi[i]! * mp[i]!) / (sq[i]! - mi[i]! * mi[i]! + eps);
      b[i] = mp[i]! - a[i]! * mi[i]!;
    }
    const ma = boxMean(a, w, h, r);
    const mb = boxMean(b, w, h, r);
    for (let i = 0; i < n; i++) ma[i] = p[i]! + (ma[i]! * y2[i]! + mb[i]! - p[i]!) * color;
    return ma;
  };
  const cr = smooth(y.map((v, i) => d[i * 4]! - v));
  const cb = smooth(y.map((v, i) => d[i * 4 + 2]! - v));
  for (let i = 0; i < n; i++) {
    const v = y2[i]!;
    d[i * 4] = v + cr[i]!;
    d[i * 4 + 1] = v - (0.299 * cr[i]! + 0.114 * cb[i]!) / 0.587;
    d[i * 4 + 2] = v + cb[i]!;
  }
}

/** Número al azar pero siempre el mismo para el mismo lugar, -1..1, con más valores cerca de 0. */
function noise(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return ((n & 0xffff) + (n >>> 16)) / 65535 - 1;
}

function grain(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  p: { amount: number; size: number; color: boolean },
  at: Placement,
): void {
  const cell = Math.max(1, p.size);
  // Al achicar, el grano más fino que un píxel se promedia y se ve menos.
  const k = p.amount * 0.9 * Math.min(1, cell * at.scale) * (cell > 1 ? 1.5 : 1);
  const val = (x: number, y: number, seed: number): number => {
    if (cell === 1) return noise(Math.floor(x), Math.floor(y), seed);
    const u = x / cell;
    const v = y / cell;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const f = u - i;
    const g = v - j;
    return (
      (noise(i, j, seed) * (1 - f) + noise(i + 1, j, seed) * f) * (1 - g) +
      (noise(i, j + 1, seed) * (1 - f) + noise(i + 1, j + 1, seed) * f) * g
    );
  };
  for (let y = 0, o = 0; y < h; y++)
    for (let x = 0; x < w; x++, o += 4) {
      if (!d[o + 3]) continue;
      const X = (at.x + x) / at.scale;
      const Y = (at.y + y) / at.scale;
      // Más grano en los medios tonos que en el negro y el blanco, como en la película.
      const t = luma(d, o) / 255;
      const q = k * (0.35 + 2.6 * t * (1 - t));
      const n = val(X, Y, 1) * q;
      d[o]! += n;
      d[o + 1]! += p.color ? val(X, Y, 2) * q : n;
      d[o + 2]! += p.color ? val(X, Y, 3) * q : n;
    }
}

// ---------- pixelar ----------

function pixelate(d: Uint8ClampedArray, w: number, h: number, size: number, at: Placement): void {
  // Los bloques se cuentan desde el origen del documento: así coinciden entre pedazos.
  const cuts = (o: number, len: number): number[] => {
    const out = [0];
    for (let b = Math.floor(o / size) + 1; ; b++) {
      const v = Math.round(b * size - o);
      if (v >= len) break;
      if (v > out[out.length - 1]!) out.push(v);
    }
    out.push(len);
    return out;
  };
  const xs = cuts(at.x, w);
  const ys = cuts(at.y, h);
  for (let j = 0; j + 1 < ys.length; j++)
    for (let i = 0; i + 1 < xs.length; i++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let y = ys[j]!; y < ys[j + 1]!; y++)
        for (let x = xs[i]!, o = (y * w + x) * 4; x < xs[i + 1]!; x++, o += 4) {
          const k = d[o + 3]!;
          r += d[o]! * k;
          g += d[o + 1]! * k;
          b += d[o + 2]! * k;
          a += k;
        }
      const n = (ys[j + 1]! - ys[j]!) * (xs[i + 1]! - xs[i]!);
      for (let y = ys[j]!; y < ys[j + 1]!; y++)
        for (let x = xs[i]!, o = (y * w + x) * 4; x < xs[i + 1]!; x++, o += 4) {
          d[o] = a ? r / a : 0;
          d[o + 1] = a ? g / a : 0;
          d[o + 2] = a ? b / a : 0;
          d[o + 3] = a / n;
        }
    }
}
