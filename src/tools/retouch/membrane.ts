// Membrana: rellena un hueco con la superficie más suave que respeta los valores de su borde
// (ecuación de Laplace). Va de grueso a fino, así una zona grande converge en pocas pasadas.

/** Qué es cada píxel: no cuenta, valor conocido o valor a calcular. */
export const VOID = 0;
export const KNOWN = 1;
export const HOLE = 2;

/** Calcula en el lugar los píxeles HOLE de `val` (3 canales intercalados). Los VOID no influyen. */
export function solveMembrane(kind: Uint8Array, val: Float32Array, w: number, h: number): void {
  // Con un marco de un píxel no hace falta mirar los bordes en cada paso.
  const W = w + 2;
  const k = new Uint8Array(W * (h + 2));
  const v = new Float32Array(k.length * 3);
  for (let y = 0; y < h; y++) {
    k.set(kind.subarray(y * w, y * w + w), (y + 1) * W + 1);
    v.set(val.subarray(y * w * 3, (y * w + w) * 3), ((y + 1) * W + 1) * 3);
  }
  solve(k, v, W, h + 2, 0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (kind[i] !== HOLE) continue;
      const p = ((y + 1) * W + x + 1) * 3;
      for (let c = 0; c < 3; c++) val[i * 3 + c] = v[p + c]!;
    }
}

/** `k` y `v` ya traen el marco. */
function solve(k: Uint8Array, v: Float32Array, W: number, H: number, level: number): void {
  const holes: number[] = [];
  for (let i = 0; i < k.length; i++) if (k[i] === HOLE) holes.push(i);
  if (!holes.length) return;
  if (Math.min(W, H) > 5) coarse(k, v, W, H, holes, level);
  const sweeps = Math.min(200, 12 << level);
  const n = holes.length;
  for (let s = 0; s < sweeps; s++)
    for (let q = 0; q < n; q++) {
      const i = holes[s & 1 ? n - 1 - q : q]!;
      let a = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let d = 0; d < 4; d++) {
        const j = d === 0 ? i - 1 : d === 1 ? i + 1 : d === 2 ? i - W : i + W;
        if (k[j] === VOID) continue;
        a++;
        r += v[j * 3]!;
        g += v[j * 3 + 1]!;
        b += v[j * 3 + 2]!;
      }
      if (!a) continue;
      // Sobrerrelajación: se pasa un poco del promedio para llegar antes.
      const o = 1.7;
      const p = i * 3;
      v[p]! += o * (r / a - v[p]!);
      v[p + 1]! += o * (g / a - v[p + 1]!);
      v[p + 2]! += o * (b / a - v[p + 2]!);
    }
}

/** Resuelve a la mitad de tamaño y usa eso como punto de partida. */
function coarse(
  k: Uint8Array,
  v: Float32Array,
  W: number,
  H: number,
  holes: readonly number[],
  level: number,
): void {
  const cw = Math.ceil((W - 2) / 2) + 2;
  const ch = Math.ceil((H - 2) / 2) + 2;
  const ck = new Uint8Array(cw * ch);
  const cv = new Float32Array(cw * ch * 3);
  const n = new Uint8Array(cw * ch);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const j = (((y - 1) >> 1) + 1) * cw + ((x - 1) >> 1) + 1;
      if (k[i] === KNOWN) {
        ck[j] = KNOWN;
        n[j]!++;
        for (let c = 0; c < 3; c++) cv[j * 3 + c]! += v[i * 3 + c]!;
      } else if (k[i] === HOLE && ck[j] === VOID) ck[j] = HOLE;
    }
  for (let j = 0; j < n.length; j++) if (n[j]) for (let c = 0; c < 3; c++) cv[j * 3 + c]! /= n[j]!;
  solve(ck, cv, cw, ch, level + 1);
  for (const i of holes) {
    const x = i % W;
    const y = (i - x) / W;
    const fx = (x - 1) / 2 + 0.75;
    const fy = (y - 1) / 2 + 0.75;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    let sum = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let d = 0; d < 4; d++) {
      const X = x0 + (d & 1);
      const Y = y0 + (d >> 1);
      const j = Y * cw + X;
      if (X >= cw || Y >= ch || ck[j] === VOID) continue;
      const t = (d & 1 ? fx - x0 : 1 - fx + x0) * (d >> 1 ? fy - y0 : 1 - fy + y0);
      sum += t;
      r += t * cv[j * 3]!;
      g += t * cv[j * 3 + 1]!;
      b += t * cv[j * 3 + 2]!;
    }
    if (!sum) continue;
    v[i * 3] = r / sum;
    v[i * 3 + 1] = g / sum;
    v[i * 3 + 2] = b / sum;
  }
}
