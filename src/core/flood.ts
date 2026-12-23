// Varita mágica y balde de pintura: busca los píxeles de color parecido al del punto elegido.

/** Diferencia máxima por canal (con el alfa) entre el píxel y el de referencia. */
const near = (
  d: Uint8ClampedArray,
  i: number,
  r: number,
  g: number,
  b: number,
  a: number,
  tol: number,
): number =>
  Math.max(Math.abs(d[i]! - r), Math.abs(d[i + 1]! - g), Math.abs(d[i + 2]! - b), Math.abs(d[i + 3]! - a)) -
  tol;

/** Máscara 0/255 del tamaño de la imagen. `contiguous`: solo lo conectado al punto. */
export function floodMask(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  tol: number,
  contiguous: boolean,
): Uint8Array {
  const out = new Uint8Array(w * h);
  if (x < 0 || y < 0 || x >= w || y >= h) return out;
  const s = (y * w + x) * 4;
  const r = d[s]!;
  const g = d[s + 1]!;
  const b = d[s + 2]!;
  const a = d[s + 3]!;
  const ok = (p: number) => near(d, p * 4, r, g, b, a, tol) <= 0;
  if (!contiguous) {
    for (let p = 0; p < out.length; p++) if (ok(p)) out[p] = 255;
    return out;
  }
  // Relleno por renglones: la pila guarda solo el comienzo de cada tramo.
  const stack: number[] = [y * w + x];
  while (stack.length) {
    const p = stack.pop()!;
    if (out[p] || !ok(p)) continue;
    const row = Math.floor(p / w) * w;
    let l = p;
    while (l > row && !out[l - 1] && ok(l - 1)) l--;
    let e = p;
    while (e < row + w - 1 && !out[e + 1] && ok(e + 1)) e++;
    for (let i = l; i <= e; i++) out[i] = 255;
    for (const o of [-w, w]) {
      if (l + o < 0 || l + o >= out.length) continue;
      let open = false;
      for (let i = l + o; i <= e + o; i++) {
        const can = !out[i] && ok(i);
        if (can && !open) stack.push(i);
        open = can;
      }
    }
  }
  return out;
}

/** Suaviza apenas el borde de una máscara dura (promedio de 3×3 en los bordes). */
export function antialias(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = m.slice();
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const v = m[p]!;
      if (m[p - 1] === v && m[p + 1] === v && m[p - w] === v && m[p + w] === v) continue;
      out[p] =
        (v * 4 +
          (m[p - 1]! + m[p + 1]! + m[p - w]! + m[p + w]!) * 2 +
          m[p - w - 1]! +
          m[p - w + 1]! +
          m[p + w - 1]! +
          m[p + w + 1]!) /
        16;
    }
  return out;
}
