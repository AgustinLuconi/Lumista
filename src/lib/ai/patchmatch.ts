// Relleno inteligente clásico (sin modelo de IA): PatchMatch multiescala con votación EM,
// en la línea de Wexler, Shechtman e Irani (2007) y el "Relleno según contenido" de Photoshop.
// Módulo puro (solo arreglos tipados): lo usa el Web Worker y, como plan B, el hilo principal.
//
// Nota: con `noUncheckedIndexedAccess` cada lectura de un arreglo tipado es `number | undefined`.
// En los bucles calientes los índices están acotados por construcción, por eso se usa `!`.

/** Radio del parche: parches de 7×7. */
export const R = 3;
const PS = 2 * R + 1;

export interface InpaintInput {
  width: number;
  height: number;
  /** RGBA, width × height × 4. */
  data: Uint8ClampedArray | Uint8Array;
  /** 1 = hueco. */
  mask: Uint8Array;
  /** Píxeles extra alrededor de la marca (evita halos del objeto borrado). */
  dilate?: number;
}

export interface InpaintCoreOptions {
  onProgress?: (fraction: number) => void;
  /** Para ceder el hilo entre pasos (plan B en el hilo principal). */
  pause?: () => Promise<void>;
  /** Si se pasa, se agregan datos de cada nivel (para medir). */
  debug?: { level: number; w: number; h: number; targets: number; sources: number; ms: number }[];
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Generador pseudoaleatorio chico y determinista (xorshift32). */
export function makeRng(seed = 0x9e3779b9): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** Distancia "chamfer" (aprox. euclídea) de cada píxel al píxel marcado más cercano. */
export function distanceToMask(mask: ArrayLike<number>, w: number, h: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 0 : INF;
  const A = 1;
  const B = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i]!;
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1]! + A);
      if (y > 0) {
        v = Math.min(v, d[i - w]! + A);
        if (x > 0) v = Math.min(v, d[i - w - 1]! + B);
        if (x < w - 1) v = Math.min(v, d[i - w + 1]! + B);
      }
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i]!;
      if (v === 0) continue;
      if (x < w - 1) v = Math.min(v, d[i + 1]! + A);
      if (y < h - 1) {
        v = Math.min(v, d[i + w]! + A);
        if (x < w - 1) v = Math.min(v, d[i + w + 1]! + B);
        if (x > 0) v = Math.min(v, d[i + w - 1]! + B);
      }
      d[i] = v;
    }
  return d;
}

/** Máscara 0/1 a partir de RGBA: hueco = píxel claro y opaco. Devuelve también su rectángulo. */
export function maskFromRGBA(
  rgba: ArrayLike<number>,
  w: number,
  h: number,
): { mask: Uint8Array; box: Box | null } {
  const mask = new Uint8Array(w * h);
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0, p = 0; p < mask.length; i += 4, p++) {
    if (rgba[i + 3]! > 16 && Math.max(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!) > 127) {
      mask[p] = 1;
      const x = p % w;
      const y = (p / w) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { mask, box: x1 < 0 ? null : { x0, y0, x1, y1 } };
}

/** Zona de trabajo: el rectángulo de la marca más un margen generoso (de ahí salen las texturas). */
export function workRegion(box: Box, W: number, H: number): { x: number; y: number; w: number; h: number } {
  const mw = box.x1 - box.x0 + 1;
  const mh = box.y1 - box.y0 + 1;
  const margin = Math.round(Math.max(24, Math.min(Math.max(mw, mh), 600)));
  const x = Math.max(0, box.x0 - margin);
  const y = Math.max(0, box.y0 - margin);
  return { x, y, w: Math.min(W, box.x1 + margin + 1) - x, h: Math.min(H, box.y1 + margin + 1) - y };
}

/** Recorta una máscara de W de ancho al rectángulo dado. */
export function cropMask(
  m: Uint8Array,
  W: number,
  r: { x: number; y: number; w: number; h: number },
): Uint8Array {
  const out = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) out.set(m.subarray((r.y + y) * W + r.x, (r.y + y) * W + r.x + r.w), y * r.w);
  return out;
}

/** Máscara achicada: hueco si cualquier píxel original lo era. */
export function shrinkMask(m: Uint8Array, w: number, h: number, sw: number, sh: number): Uint8Array {
  const sx = sw / w;
  const sy = sh / h;
  const out = new Uint8Array(sw * sh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (m[y * w + x]) out[Math.min(sh - 1, (y * sy) | 0) * sw + Math.min(sw - 1, (x * sx) | 0)] = 1;
  return out;
}

/**
 * Mezcla con borde suave: adentro de la marca se usa el relleno y se funde hacia afuera en `feather` px.
 * Modifica `dst` (RGBA) en el lugar.
 */
export function featherBlend(
  dst: Uint8ClampedArray,
  filled: ArrayLike<number>,
  mask: Uint8Array,
  w: number,
  h: number,
  feather: number,
): void {
  const dist = distanceToMask(mask, w, h);
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    const d = dist[p]!;
    if (d > feather) continue;
    const a = d <= 1 ? 1 : Math.max(0, 1 - (d - 1) / (feather - 0.5));
    for (let c = 0; c < 4; c++) dst[i + c] = dst[i + c]! + (filled[i + c]! - dst[i + c]!) * a;
  }
}

// ---------------------------------------------------------------- algoritmo

interface Level {
  w: number;
  h: number;
  img: Float32Array;
  hole: Uint8Array;
}
interface PreparedLevel extends Level {
  valid: Uint8Array;
  validList: Int32Array;
  targets: Int32Array;
  extent: number;
}

/** Tabla de sumas acumuladas de la máscara, para contar huecos en ventanas rápido. */
function integral(hole: Uint8Array, w: number, h: number): Int32Array {
  const S = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += hole[y * w + x]!;
      S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1]! + row;
    }
  }
  return S;
}
const boxSum = (S: Int32Array, w: number, x0: number, y0: number, x1: number, y1: number): number =>
  S[(y1 + 1) * (w + 1) + x1 + 1]! -
  S[y0 * (w + 1) + x1 + 1]! -
  S[(y1 + 1) * (w + 1) + x0]! +
  S[y0 * (w + 1) + x0]!;

/** Prepara un nivel: fuentes válidas (parches completos sin hueco) y objetivos (parches que tocan el hueco). */
function prepareLevel(L: Level): PreparedLevel {
  const { w, h, hole } = L;
  const S = integral(hole, w, h);
  const valid = new Uint8Array(w * h);
  const validList: number[] = [];
  for (let y = R; y < h - R; y++)
    for (let x = R; x < w - R; x++) {
      if (boxSum(S, w, x - R, y - R, x + R, y + R) === 0) {
        valid[y * w + x] = 1;
        validList.push(y * w + x);
      }
    }
  const targets: number[] = [];
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (hole[y * w + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  if (x1 >= 0) {
    for (let y = Math.max(0, y0 - R); y <= Math.min(h - 1, y1 + R); y++)
      for (let x = Math.max(0, x0 - R); x <= Math.min(w - 1, x1 + R); x++) {
        const n = boxSum(
          S,
          w,
          Math.max(0, x - R),
          Math.max(0, y - R),
          Math.min(w - 1, x + R),
          Math.min(h - 1, y + R),
        );
        if (n > 0) targets.push(y * w + x);
      }
  }
  return {
    ...L,
    valid,
    validList: Int32Array.from(validList),
    targets: Int32Array.from(targets),
    extent: x1 >= 0 ? Math.max(x1 - x0 + 1, y1 - y0 + 1) : 0,
  };
}

/** Nivel más chico (la mitad): promedia solo píxeles conocidos; hueco si algún píxel lo era. */
function downsample(L: Level): Level {
  const w = Math.ceil(L.w / 2);
  const h = Math.ceil(L.h / 2);
  const img = new Float32Array(w * h * 4);
  const hole = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let n = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let anyHole = 0;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const sx = 2 * x + dx;
          const sy = 2 * y + dy;
          if (sx >= L.w || sy >= L.h) continue;
          const i = sy * L.w + sx;
          if (L.hole[i]) {
            anyHole = 1;
            continue;
          }
          const k = i * 4;
          r += L.img[k]!;
          g += L.img[k + 1]!;
          b += L.img[k + 2]!;
          a += L.img[k + 3]!;
          n++;
        }
      const o = (y * w + x) * 4;
      if (n) {
        img[o] = r / n;
        img[o + 1] = g / n;
        img[o + 2] = b / n;
        img[o + 3] = a / n;
      }
      hole[y * w + x] = anyHole;
    }
  return { w, h, img, hole };
}

/** Relleno inicial suave del hueco (de afuera hacia adentro, promediando vecinos ya conocidos). */
function diffuseFill(L: Level): void {
  const { w, h, img, hole } = L;
  const known = new Uint8Array(w * h);
  for (let i = 0; i < known.length; i++) known[i] = hole[i] ? 0 : 1;
  let front: number[] = [];
  for (let i = 0; i < known.length; i++) if (!known[i]) front.push(i);
  let guard = 0;
  while (front.length && guard++ < w + h) {
    const done: number[] = [];
    const rest: number[] = [];
    for (const i of front) {
      const x = i % w;
      const y = (i / w) | 0;
      let n = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (!known[j]) continue;
          const k = j * 4;
          r += img[k]!;
          g += img[k + 1]!;
          b += img[k + 2]!;
          a += img[k + 3]!;
          n++;
        }
      if (n) {
        const k = i * 4;
        img[k] = r / n;
        img[k + 1] = g / n;
        img[k + 2] = b / n;
        img[k + 3] = a / n;
        done.push(i);
      } else rest.push(i);
    }
    for (const i of done) known[i] = 1;
    if (!done.length) break;
    front = rest;
  }
}

/** Resuelve un nivel: iteraciones EM (PatchMatch + votación). */
function makeSolver(L: PreparedLevel, rng: () => number) {
  const { w, h, img, hole, valid, validList, targets } = L;
  const nnf = new Int32Array(w * h).fill(-1);
  const dist = new Float32Array(w * h);
  const acc = new Float32Array(w * h * 4);
  const ws = new Float32Array(w * h);
  const maxR = Math.max(w, h);

  // Distancia entre el parche objetivo centrado en (px,py) y el fuente en (qx,qy) (con corte temprano).
  function patchDist(px: number, py: number, qx: number, qy: number, best: number): number {
    const y0 = py - R < 0 ? -py : -R;
    const y1 = py + R >= h ? h - 1 - py : R;
    const x0 = px - R < 0 ? -px : -R;
    const x1 = px + R >= w ? w - 1 - px : R;
    let s = 0;
    for (let dy = y0; dy <= y1; dy++) {
      let a = ((py + dy) * w + px + x0) * 4;
      let b = ((qy + dy) * w + qx + x0) * 4;
      for (let dx = x0; dx <= x1; dx++, a += 4, b += 4) {
        const d0 = img[a]! - img[b]!;
        const d1 = img[a + 1]! - img[b + 1]!;
        const d2 = img[a + 2]! - img[b + 2]!;
        const d3 = img[a + 3]! - img[b + 3]!;
        s += d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
      }
      if (s >= best) return s;
    }
    return s;
  }
  const randomValid = (): number => validList[(rng() * validList.length) | 0]!;

  function recomputeDist(): void {
    for (let t = 0; t < targets.length; t++) {
      const p = targets[t]!;
      const q = nnf[p]!;
      dist[p] = patchDist(p % w, (p / w) | 0, q % w, (q / w) | 0, Infinity);
    }
  }

  // Hereda el campo de correspondencias del nivel más chico (coordenadas × 2).
  function initFromCoarse(C: Level, cnnf: Int32Array): void {
    for (let t = 0; t < targets.length; t++) {
      const p = targets[t]!;
      const px = p % w;
      const py = (p / w) | 0;
      const cx = Math.min(C.w - 1, px >> 1);
      const cy = Math.min(C.h - 1, py >> 1);
      const cq = cnnf[cy * C.w + cx]!;
      let q = -1;
      if (cq >= 0) {
        const qx = 2 * (cq % C.w) + (px - 2 * cx);
        const qy = 2 * ((cq / C.w) | 0) + (py - 2 * cy);
        if (qx >= 0 && qy >= 0 && qx < w && qy < h && valid[qy * w + qx]) q = qy * w + qx;
      }
      nnf[p] = q >= 0 ? q : randomValid();
    }
  }

  function tryCand(p: number, px: number, py: number, qx: number, qy: number): void {
    if (qx < R || qy < R || qx >= w - R || qy >= h - R) return;
    const q = qy * w + qx;
    if (!valid[q] || q === nnf[p]) return;
    const d = patchDist(px, py, qx, qy, dist[p]!);
    if (d < dist[p]!) {
      dist[p] = d;
      nnf[p] = q;
    }
  }

  // Una pasada de PatchMatch: propagación desde los vecinos + búsqueda aleatoria.
  function patchMatch(iter: number): void {
    const fwd = (iter & 1) === 0;
    const n = targets.length;
    const step = fwd ? -1 : 1;
    for (let k = 0; k < n; k++) {
      const p = targets[fwd ? k : n - 1 - k]!;
      const px = p % w;
      const py = (p / w) | 0;
      // propagación horizontal y vertical
      const nx = px + step;
      const ny = py + step;
      if (nx >= 0 && nx < w) {
        const q = nnf[py * w + nx]!;
        if (q >= 0) tryCand(p, px, py, (q % w) - step, (q / w) | 0);
      }
      if (ny >= 0 && ny < h) {
        const q = nnf[ny * w + px]!;
        if (q >= 0) tryCand(p, px, py, q % w, ((q / w) | 0) - step);
      }
      // búsqueda aleatoria en ventanas cada vez más chicas
      const cq = nnf[p]!;
      const cx = cq % w;
      const cy = (cq / w) | 0;
      for (let r = maxR; r >= 1; r >>= 1) {
        tryCand(p, px, py, cx + Math.round((rng() * 2 - 1) * r), cy + Math.round((rng() * 2 - 1) * r));
      }
    }
  }

  // Votación: cada píxel del hueco es el promedio ponderado de lo que proponen los parches que lo cubren.
  function vote(sharp = 1): void {
    const n = targets.length;
    const nd = new Float32Array(n);
    for (let t = 0; t < n; t++) nd[t] = dist[targets[t]!]! / (PS * PS);
    const sorted = Float32Array.from(nd).sort();
    const s2 = Math.max(1, sorted[Math.floor(sorted.length * 0.75)] || 1) / sharp;
    for (let t = 0; t < n; t++) {
      const p = targets[t]!;
      if (!hole[p]) continue;
      ws[p] = 0;
      const k = p * 4;
      acc[k] = acc[k + 1] = acc[k + 2] = acc[k + 3] = 0;
    }
    for (let t = 0; t < n; t++) {
      const p = targets[t]!;
      const q = nnf[p]!;
      const px = p % w;
      const py = (p / w) | 0;
      const wt = Math.exp(-nd[t]! / (2 * s2)) + 1e-12;
      const y0 = py - R < 0 ? -py : -R;
      const y1 = py + R >= h ? h - 1 - py : R;
      const x0 = px - R < 0 ? -px : -R;
      const x1 = px + R >= w ? w - 1 - px : R;
      const qx = q % w;
      const qy = (q / w) | 0;
      for (let dy = y0; dy <= y1; dy++) {
        let x = (py + dy) * w + px + x0;
        let b = ((qy + dy) * w + qx + x0) * 4;
        for (let dx = x0; dx <= x1; dx++, x++, b += 4) {
          if (!hole[x]) continue;
          const a = x * 4;
          acc[a] = acc[a]! + wt * img[b]!;
          acc[a + 1] = acc[a + 1]! + wt * img[b + 1]!;
          acc[a + 2] = acc[a + 2]! + wt * img[b + 2]!;
          acc[a + 3] = acc[a + 3]! + wt * img[b + 3]!;
          ws[x] = ws[x]! + wt;
        }
      }
    }
    for (let t = 0; t < n; t++) {
      const p = targets[t]!;
      if (!hole[p] || ws[p]! <= 0) continue;
      const k = p * 4;
      const iw = 1 / ws[p]!;
      img[k] = acc[k]! * iw;
      img[k + 1] = acc[k + 1]! * iw;
      img[k + 2] = acc[k + 2]! * iw;
      img[k + 3] = acc[k + 3]! * iw;
    }
  }

  // Inicio "en capas de cebolla" para el nivel más chico: se rellena desde el borde hacia adentro,
  // buscando para cada píxel el parche que mejor coincide con lo ya conocido. Así las líneas
  // (horizonte, bordes) siguen de largo en vez de que gane la textura más lisa.
  function onionInit(): void {
    const known = new Uint8Array(w * h);
    for (let i = 0; i < known.length; i++) known[i] = hole[i] ? 0 : 1;
    // si hay demasiadas fuentes, se usa una muestra (el resultado lo afina después PatchMatch)
    let holeCount = 0;
    for (let i = 0; i < hole.length; i++) holeCount += hole[i]!;
    const maxSrc = Math.max(200, Math.floor(8e6 / Math.max(1, holeCount * PS * PS)));
    let src = validList;
    if (src.length > maxSrc) {
      src = new Int32Array(maxSrc);
      for (let i = 0; i < maxSrc; i++) src[i] = randomValid();
    }
    const isFront = (i: number): boolean => {
      const x = i % w;
      const y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && known[ny * w + nx]) return true;
        }
      return false;
    };
    let front: number[] = [];
    for (let i = 0; i < hole.length; i++) if (hole[i] && isFront(i)) front.push(i);
    while (front.length) {
      const filled: number[] = [];
      for (const p of front) {
        const px = p % w;
        const py = (p / w) | 0;
        const y0 = py - R < 0 ? -py : -R;
        const y1 = py + R >= h ? h - 1 - py : R;
        const x0 = px - R < 0 ? -px : -R;
        const x1 = px + R >= w ? w - 1 - px : R;
        let nk = 0;
        for (let dy = y0; dy <= y1; dy++)
          for (let dx = x0; dx <= x1; dx++) nk += known[(py + dy) * w + px + dx]!;
        let best = Infinity;
        let bq = src[0]!;
        for (let s = 0; s < src.length; s++) {
          const q = src[s]!;
          const qx = q % w;
          const qy = (q / w) | 0;
          let sum = 0;
          let n = 0;
          const limit = best * nk;
          for (let dy = y0; dy <= y1 && sum < limit; dy++) {
            let x = (py + dy) * w + px + x0;
            let a = x * 4;
            let b = ((qy + dy) * w + qx + x0) * 4;
            for (let dx = x0; dx <= x1; dx++, x++, a += 4, b += 4) {
              if (!known[x]) continue;
              const d0 = img[a]! - img[b]!;
              const d1 = img[a + 1]! - img[b + 1]!;
              const d2 = img[a + 2]! - img[b + 2]!;
              const d3 = img[a + 3]! - img[b + 3]!;
              sum += d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
              n++;
            }
          }
          const v = n ? sum / n : Infinity;
          if (v < best) {
            best = v;
            bq = q;
          }
        }
        const k = p * 4;
        const b = bq * 4;
        img[k] = img[b]!;
        img[k + 1] = img[b + 1]!;
        img[k + 2] = img[b + 2]!;
        img[k + 3] = img[b + 3]!;
        nnf[p] = bq;
        filled.push(p);
      }
      for (const p of filled) known[p] = 1;
      const next = new Set<number>();
      for (const p of filled) {
        const x = p % w;
        const y = (p / w) | 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const j = ny * w + nx;
            if (hole[j] && !known[j]) next.add(j);
          }
      }
      front = [...next];
    }
    for (let t = 0; t < targets.length; t++) if (nnf[targets[t]!]! < 0) nnf[targets[t]!] = randomValid();
    recomputeDist();
  }

  return { nnf, onionInit, initFromCoarse, recomputeDist, patchMatch, vote };
}

/** Algoritmo completo: devuelve RGBA del mismo tamaño con el hueco rellenado. */
export async function inpaintCore(
  input: InpaintInput,
  opts: InpaintCoreOptions = {},
): Promise<Uint8ClampedArray> {
  const { width: W, height: H, data, mask } = input;
  const onProgress = opts.onProgress ?? (() => {});
  const pause = opts.pause ?? null;
  const rng = makeRng(1234567);

  // Nivel 0: imagen en flotantes + hueco (dilatado unos píxeles para no dejar halos del objeto).
  const img0 = new Float32Array(W * H * 4);
  for (let i = 0; i < img0.length; i++) img0[i] = data[i]!;
  const hole0 = new Uint8Array(W * H);
  for (let i = 0; i < hole0.length; i++) hole0[i] = mask[i] ? 1 : 0;
  const dil = (input.dilate ?? 0) | 0;
  if (dil > 0) {
    const d = distanceToMask(hole0, W, H);
    for (let i = 0; i < hole0.length; i++) hole0[i] = d[i]! <= dil ? 1 : 0;
  }

  // Pirámide: se achica hasta que el hueco mida pocos parches.
  const levels: PreparedLevel[] = [prepareLevel({ w: W, h: H, img: img0, hole: hole0 })];
  if (!levels[0]!.targets.length) return new Uint8ClampedArray(data);
  if (levels[0]!.validList.length < 16) throw new Error('No hay suficiente imagen alrededor para rellenar');
  for (;;) {
    const L = levels[levels.length - 1]!;
    if (L.extent <= 2.5 * PS) break;
    if (Math.min(Math.ceil(L.w / 2), Math.ceil(L.h / 2)) < 3 * PS) break;
    const n = prepareLevel(downsample(L));
    if (n.validList.length < 24) break;
    levels.push(n);
  }

  // Presupuesto de iteraciones por nivel (más en los chicos, que son baratos).
  const top = levels.length - 1;
  const plan = levels.map((L, i) => {
    const em = i === top ? 6 : i === 0 ? 3 : 4;
    const pm = i === 0 ? 2 : 3;
    return { em, pm, cost: L.targets.length * em * (pm + 1) };
  });
  const total = plan.reduce((s, p) => s + p.cost, 0) || 1;
  let done = 0;

  let prev: { L: PreparedLevel; nnf: Int32Array } | null = null;
  for (let li = top; li >= 0; li--) {
    const L = levels[li]!;
    const { em, pm, cost } = plan[li]!;
    const tl = Date.now();
    const S = makeSolver(L, rng);
    if (!prev) {
      diffuseFill(L);
      S.onionInit();
    } else {
      S.initFromCoarse(prev.L, prev.nnf);
      S.recomputeDist();
      S.vote(); // primera estimación del hueco con los píxeles de este nivel
      S.recomputeDist();
    }
    for (let e = 0; e < em; e++) {
      for (let k = 0; k < pm; k++) S.patchMatch(k + e);
      // en la última pasada del nivel final se vota más "afilado" para no lavar la textura
      S.vote(li === 0 && e === em - 1 ? 3 : 1);
      if (e < em - 1 || li > 0) S.recomputeDist();
      done += cost / em;
      onProgress(Math.min(0.99, done / total));
      if (pause) await pause();
    }
    opts.debug?.push({
      level: li,
      w: L.w,
      h: L.h,
      targets: L.targets.length,
      sources: L.validList.length,
      ms: Date.now() - tl,
    });
    prev = { L, nnf: S.nnf };
  }

  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < out.length; i++) out[i] = img0[i]!;
  return out;
}
