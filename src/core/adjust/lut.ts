// Tablas de color 3D: aplicar (interpolación tetraédrica) y leer archivos .cube.
import { UserFacingError } from '@/lib/ai/errors';
import type { LutAdj } from './types';

export function lutFn(a: LutAdj): ((d: Uint8ClampedArray) => void) | null {
  const k = Math.min(100, Math.max(0, a.amount)) / 100;
  const { size: n, data: t } = a;
  if (!k || n < 2 || t.length < n ** 3 * 3) return null;
  // Celda y posición dentro de la celda para cada valor posible.
  const cell = new Int32Array(256);
  const frac = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const p = (i / 255) * (n - 1);
    cell[i] = Math.min(n - 2, Math.floor(p));
    frac[i] = p - cell[i]!;
  }
  const X = 3;
  const Y = 3 * n;
  const Z = 3 * n * n;
  const w = 255 * k;
  const u = 1 - k;
  return (d) => {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]!;
      const g = d[i + 1]!;
      const b = d[i + 2]!;
      const fr = frac[r]!;
      const fg = frac[g]!;
      const fb = frac[b]!;
      const o = cell[r]! * X + cell[g]! * Y + cell[b]! * Z;
      const e = o + X + Y + Z;
      let p: number;
      let q: number;
      let w0: number;
      let w1: number;
      let w2: number;
      let w3: number;
      if (fr >= fg) {
        if (fg >= fb) {
          p = o + X;
          q = o + X + Y;
          w0 = 1 - fr;
          w1 = fr - fg;
          w2 = fg - fb;
          w3 = fb;
        } else if (fr >= fb) {
          p = o + X;
          q = o + X + Z;
          w0 = 1 - fr;
          w1 = fr - fb;
          w2 = fb - fg;
          w3 = fg;
        } else {
          p = o + Z;
          q = o + X + Z;
          w0 = 1 - fb;
          w1 = fb - fr;
          w2 = fr - fg;
          w3 = fg;
        }
      } else if (fb >= fg) {
        p = o + Z;
        q = o + Y + Z;
        w0 = 1 - fb;
        w1 = fb - fg;
        w2 = fg - fr;
        w3 = fr;
      } else if (fb >= fr) {
        p = o + Y;
        q = o + Y + Z;
        w0 = 1 - fg;
        w1 = fg - fb;
        w2 = fb - fr;
        w3 = fr;
      } else {
        p = o + Y;
        q = o + X + Y;
        w0 = 1 - fg;
        w1 = fg - fr;
        w2 = fr - fb;
        w3 = fb;
      }
      d[i] = u * r + w * (w0 * t[o]! + w1 * t[p]! + w2 * t[q]! + w3 * t[e]!);
      d[i + 1] = u * g + w * (w0 * t[o + 1]! + w1 * t[p + 1]! + w2 * t[q + 1]! + w3 * t[e + 1]!);
      d[i + 2] = u * b + w * (w0 * t[o + 2]! + w1 * t[p + 2]! + w2 * t[q + 2]! + w3 * t[e + 2]!);
    }
  };
}

/** Tamaño máximo que se guarda: las tablas más finas se reducen (33 es el estándar y casi no se nota). */
const KEEP = 33;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

type Vec = [number, number, number];

/** Lee un archivo .cube (1D o 3D). `fallback` es el nombre si el archivo no trae uno. */
export function parseCube(text: string, fallback = 'LUT'): LutAdj {
  let name = '';
  let size = 0;
  let dims: 1 | 3 | 0 = 0;
  const lo: Vec = [0, 0, 0];
  const hi: Vec = [1, 1, 1];
  const v: number[] = [];
  const nums = (s: string[], n: number): number[] => {
    const out = s.slice(0, n).map((x) => (x.trim() === '' ? NaN : Number(x)));
    if (out.length < n || out.some((x) => !Number.isFinite(x)))
      throw new UserFacingError('El archivo .cube está dañado: hay una línea que no se entiende.');
    return out;
  };
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const title = /^TITLE\s+"?([^"]*)"?/i.exec(line);
    if (title) {
      name = title[1]!.trim();
      continue;
    }
    const [head = '', ...rest] = line.split(/\s+/);
    if (/^[-+.\d]/.test(head)) {
      if (!dims) throw new UserFacingError('El archivo no es una tabla .cube válida: no dice su tamaño.');
      if (v.length >= (dims === 3 ? size ** 3 : size) * 3) continue;
      v.push(...nums([head, ...rest], 3));
      continue;
    }
    switch (head.toUpperCase()) {
      case 'LUT_3D_SIZE':
      case 'LUT_1D_SIZE': {
        dims = head.includes('3') ? 3 : 1;
        size = nums(rest, 1)[0]!;
        const max = dims === 3 ? 129 : 65536;
        if (!Number.isInteger(size) || size < 2 || size > max)
          throw new UserFacingError(`El tamaño de la tabla no es válido (tiene que ser de 2 a ${max}).`);
        break;
      }
      case 'DOMAIN_MIN':
        [lo[0], lo[1], lo[2]] = nums(rest, 3) as Vec;
        break;
      case 'DOMAIN_MAX':
        [hi[0], hi[1], hi[2]] = nums(rest, 3) as Vec;
        break;
      case 'LUT_3D_INPUT_RANGE':
      case 'LUT_1D_INPUT_RANGE': {
        const [a, b] = nums(rest, 2);
        lo.fill(a!);
        hi.fill(b!);
        break;
      }
      // Otras palabras clave: se ignoran.
    }
  }
  if (!dims) throw new UserFacingError('El archivo no es una tabla .cube válida: no dice su tamaño.');
  if (v.length < (dims === 3 ? size ** 3 : size) * 3)
    throw new UserFacingError('El archivo .cube está incompleto: faltan colores.');
  if (lo.some((x, i) => !(hi[i]! > x)))
    throw new UserFacingError('El archivo .cube está dañado: el rango de entrada no es válido.');

  const plain = lo.every((x) => x === 0) && hi.every((x) => x === 1);
  const done = (n: number, data: Float32Array): LutAdj => ({
    kind: 'lut',
    name: (name || fallback).slice(0, 60),
    size: n,
    data,
    amount: 100,
  });
  if (dims === 3 && plain && size <= KEEP) return done(size, Float32Array.from(v, clamp01));

  const n = dims === 3 ? Math.min(size, KEEP) : KEEP;
  const out = new Float32Array(n ** 3 * 3);
  const at = dims === 3 ? sample3(v, size) : sample1(v, size);
  let i = 0;
  const c: Vec = [0, 0, 0];
  const pos = (j: number, k: number) => clamp01((j / (n - 1) - lo[k]!) / (hi[k]! - lo[k]!)) * (size - 1);
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        at(pos(r, 0), pos(g, 1), pos(b, 2), c);
        for (const x of c) out[i++] = clamp01(x);
      }
  return done(n, out);
}

type Sampler = (r: number, g: number, b: number, out: Vec) => void;

const sample1 =
  (v: readonly number[], n: number): Sampler =>
  (r, g, b, out) => {
    [r, g, b].forEach((p, k) => {
      const i = Math.min(n - 2, Math.floor(p));
      const f = p - i;
      out[k] = v[i * 3 + k]! * (1 - f) + v[(i + 1) * 3 + k]! * f;
    });
  };

const sample3 =
  (v: readonly number[], n: number): Sampler =>
  (r, g, b, out) => {
    const i = [r, g, b].map((p) => Math.min(n - 2, Math.floor(p))) as Vec;
    const f = [r - i[0], g - i[1], b - i[2]] as const;
    out.fill(0);
    for (let c = 0; c < 8; c++) {
      const x = c & 1;
      const y = (c >> 1) & 1;
      const z = c >> 2;
      const w = (x ? f[0] : 1 - f[0]) * (y ? f[1] : 1 - f[1]) * (z ? f[2] : 1 - f[2]);
      if (!w) continue;
      const o = (i[0] + x + (i[1] + y) * n + (i[2] + z) * n * n) * 3;
      for (let k = 0; k < 3; k++) out[k]! += w * v[o + k]!;
    }
  };
