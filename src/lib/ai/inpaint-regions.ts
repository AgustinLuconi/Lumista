// Borrado con IA, parte pura (solo arreglos tipados, sin canvas ni modelo): qué recortes procesar, la entrada
// del modelo, el ajuste de color, la recuperación de detalle y la mezcla final. Se prueba sola.
//
// Dos tamaños conviven: el recorte "grande" (píxeles de la foto) y el "chico" (lo que ve el modelo, 512 px).
import { distanceToMask, makeRng, type Box } from './patchmatch';

/** Lado de la entrada del modelo. */
export const AI_SIDE = 512;
/** El recorte mide esto por el lado mayor del hueco: el modelo necesita ver bastante alrededor. */
const CONTEXT = 2.6;
/** Cantidad máxima de recortes por pedido (cada uno tarda un par de segundos). */
export const MAX_REGIONS = 5;

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}
type RGBA = Uint8ClampedArray<ArrayBuffer>;

const bw = (b: Box) => b.x1 - b.x0 + 1;
const bh = (b: Box) => b.y1 - b.y0 + 1;
const longest = (b: Box) => Math.max(bw(b), bh(b));
const join = (a: Box, b: Box): Box => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});
const gap = (a: Box, b: Box): number =>
  Math.max(0, a.x0 - b.x1 - 1, b.x0 - a.x1 - 1, a.y0 - b.y1 - 1, b.y0 - a.y1 - 1);

/** Rectángulo justo de lo marcado dentro de `r` y cuántos píxeles son. */
function tight(mask: Uint8Array, w: number, r: Box): { box: Box; n: number } | null {
  let n = 0;
  const b = { x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
  for (let y = r.y0; y <= r.y1; y++)
    for (let x = r.x0; x <= r.x1; x++) {
      if (!mask[y * w + x]) continue;
      n++;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      b.y1 = y;
    }
  return n ? { box: b, n } : null;
}

/** Rectángulos de las manchas separadas de la máscara. */
export function components(mask: Uint8Array, w: number, h: number): Box[] {
  // Sobre una grilla achicada: alcanza para agrupar y es rápido con fotos grandes.
  const f = Math.max(1, Math.ceil(Math.max(w, h) / 512));
  const gw = Math.ceil(w / f);
  const gh = Math.ceil(h / f);
  const cells: (Box | null)[] = new Array<Box | null>(gw * gh).fill(null);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      const k = ((y / f) | 0) * gw + ((x / f) | 0);
      const c = cells[k];
      if (!c) cells[k] = { x0: x, y0: y, x1: x, y1: y };
      else {
        if (x < c.x0) c.x0 = x;
        if (x > c.x1) c.x1 = x;
        c.y1 = y;
      }
    }
  const out: Box[] = [];
  for (let s = 0; s < cells.length; s++) {
    if (!cells[s]) continue;
    let box = cells[s]!;
    const stack = [s];
    cells[s] = null;
    while (stack.length) {
      const i = stack.pop()!;
      const cx = i % gw;
      const cy = (i / gw) | 0;
      for (let ny = Math.max(0, cy - 1); ny <= Math.min(gh - 1, cy + 1); ny++)
        for (let nx = Math.max(0, cx - 1); nx <= Math.min(gw - 1, cx + 1); nx++) {
          const c = cells[ny * gw + nx];
          if (!c) continue;
          box = join(box, c);
          cells[ny * gw + nx] = null;
          stack.push(ny * gw + nx);
        }
    }
    out.push(box);
  }
  return out;
}

/**
 * Zonas a procesar por separado. Las manchas vecinas van juntas; las largas y finas (un cable) se parten,
 * porque en un solo recorte de 512 px perderían casi toda la definición.
 */
export function planRegions(mask: Uint8Array, w: number, h: number): Box[] {
  const list = components(mask, w, h);
  const merge = (i: number, j: number) => {
    list[i] = join(list[i]!, list[j]!);
    list.splice(j, 1);
  };
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < list.length && !again; i++)
      for (let j = i + 1; j < list.length && !again; j++) {
        const a = list[i]!;
        const b = list[j]!;
        const both = longest(join(a, b));
        // Juntas si casi no cuesta definición: entran holgadas en 512 px o quedan muy cerca.
        if (both * CONTEXT <= AI_SIDE || gap(a, b) < 0.2 * Math.max(longest(a), longest(b))) {
          merge(i, j);
          again = true;
        }
      }
  }
  while (list.length > MAX_REGIONS) {
    let best: [number, number, number] = [0, 1, Infinity];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const s = longest(join(list[i]!, list[j]!));
        if (s < best[2]) best = [i, j, s];
      }
    merge(best[0], best[1]);
  }
  let budget = MAX_REGIONS - list.length;
  const out: Box[] = [];
  const queue = [...list];
  while (queue.length) {
    const t = tight(mask, w, queue.pop()!);
    if (!t) continue;
    const { box: b, n } = t;
    const wide = bw(b) >= bh(b);
    const thin = n / longest(b) ** 2 < 0.16;
    if (budget > 0 && thin && longest(b) > 1.2 * AI_SIDE) {
      budget--;
      const m = wide ? (b.x0 + b.x1) >> 1 : (b.y0 + b.y1) >> 1;
      queue.unshift(
        wide ? { ...b, x1: m } : { ...b, y1: m },
        wide ? { ...b, x0: m + 1 } : { ...b, y0: m + 1 },
      );
    } else out.push(b);
  }
  return out;
}

/** Recorte cuadrado (o lo que permita la foto) alrededor del hueco, con contexto generoso. */
export function planCrop(b: Box, W: number, H: number): Area {
  const long = longest(b);
  const short = Math.min(bw(b), bh(b));
  // Un hueco alargado ya tiene foto de sobra a los costados: con menos recorte queda más definido.
  const side = Math.round(Math.max(AI_SIDE, Math.min(long * CONTEXT, Math.max(long * 1.4, short * 5))));
  const w = Math.min(W, side);
  const h = Math.min(H, side);
  const place = (c: number, s: number, S: number) => Math.max(0, Math.min(S - s, Math.round(c - s / 2)));
  return { x: place((b.x0 + b.x1 + 1) / 2, w, W), y: place((b.y0 + b.y1 + 1) / 2, h, H), w, h };
}

/** Cuánto se agranda la marca: tapa el halo del objeto y deja lugar para fundir. */
export const growFor = (b: Box): number =>
  Math.round(Math.max(4, Math.min(28, Math.min(bw(b), bh(b)) * 0.04)));

/** Agranda una máscara 0/1. */
export function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const d = distanceToMask(mask, w, h);
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < out.length; i++) out[i] = d[i]! <= r ? 1 : 0;
  return out;
}

/** Cambia el tamaño promediando el área (al achicar) o interpolando (al agrandar). Devuelve RGB en flotantes. */
export function resizeRGB(
  src: ArrayLike<number>,
  w: number,
  h: number,
  dw: number,
  dh: number,
): Float32Array {
  const taps = (n: number, dn: number) => {
    const k = n / dn;
    return Array.from({ length: dn }, (_, i) => {
      const t: [number, number][] = [];
      if (k > 1) {
        const a = i * k;
        const b = Math.min(n, (i + 1) * k);
        for (let j = Math.floor(a); j < b; j++) t.push([j, (Math.min(b, j + 1) - Math.max(a, j)) / (b - a)]);
      } else {
        const f = Math.max(0, Math.min(n - 1, (i + 0.5) * k - 0.5));
        const j = Math.floor(f);
        t.push([j, 1 - (f - j)]);
        if (j + 1 < n) t.push([j + 1, f - j]);
      }
      return t;
    });
  };
  const tx = taps(w, dw);
  const ty = taps(h, dh);
  const mid = new Float32Array(dw * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < dw; x++) {
      const o = (y * dw + x) * 3;
      for (const [j, k] of tx[x]!) {
        const i = (y * w + j) * 4;
        mid[o] = mid[o]! + src[i]! * k;
        mid[o + 1] = mid[o + 1]! + src[i + 1]! * k;
        mid[o + 2] = mid[o + 2]! + src[i + 2]! * k;
      }
    }
  const out = new Float32Array(dw * dh * 3);
  for (let y = 0; y < dh; y++)
    for (const [j, k] of ty[y]!)
      for (let x = 0, o = y * dw * 3, i = j * dw * 3; x < dw * 3; x++, o++, i++)
        out[o] = out[o]! + mid[i]! * k;
  return out;
}

/** Tamaño chico para un recorte: entra en AI_SIDE sin deformarse. */
export function lowSize(w: number, h: number): [number, number] {
  const k = AI_SIDE / Math.max(w, h);
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** Hueco en el tamaño chico: marcado si lo está cualquier píxel que cae ahí. */
export function lowHole(hole: Uint8Array, w: number, h: number, lw: number, lh: number): Uint8Array {
  const out = new Uint8Array(lw * lh);
  const sx = w / lw;
  const sy = h / lh;
  for (let y = 0; y < lh; y++) {
    const y1 = Math.min(h, Math.ceil((y + 1) * sy));
    for (let x = 0; x < lw; x++) {
      const x1 = Math.min(w, Math.ceil((x + 1) * sx));
      scan: for (let v = Math.floor(y * sy); v < y1; v++)
        for (let u = Math.floor(x * sx); u < x1; u++)
          if (hole[v * w + u]) {
            out[y * lw + x] = 1;
            break scan;
          }
    }
  }
  return out;
}

const mirror = (i: number, n: number): number => {
  if (n === 1) return 0;
  const m = i % (2 * n - 2);
  return m < n ? m : 2 * n - 2 - m;
};

/** Entrada del modelo: [0,5 − máscara, rgb(−1..1) · (1 − máscara)]. Lo que sobra se completa en espejo. */
export function modelInput(low: Float32Array, hole: Uint8Array, lw: number, lh: number): Float32Array {
  const n = AI_SIDE * AI_SIDE;
  const t = new Float32Array(4 * n);
  for (let y = 0; y < AI_SIDE; y++)
    for (let x = 0; x < AI_SIDE; x++) {
      const p = y * AI_SIDE + x;
      const i = mirror(y, lh) * lw + mirror(x, lw);
      if (hole[i]) t[p] = -0.5;
      else {
        t[p] = 0.5;
        for (let c = 0; c < 3; c++) t[(c + 1) * n + p] = low[i * 3 + c]! / 127.5 - 1;
      }
    }
  return t;
}

/** Pone en los huecos de `low` lo que devolvió el modelo. */
export function takeOutput(
  low: Float32Array,
  hole: Uint8Array,
  lw: number,
  lh: number,
  out: ArrayLike<number>,
): void {
  const n = AI_SIDE * AI_SIDE;
  for (let y = 0; y < lh; y++)
    for (let x = 0; x < lw; x++) {
      const i = y * lw + x;
      if (!hole[i]) continue;
      const p = y * AI_SIDE + x;
      for (let c = 0; c < 3; c++) low[i * 3 + c] = Math.max(0, Math.min(255, (out[c * n + p]! + 1) * 127.5));
    }
}

/** Promedio de ventana de `v·w`, y de `w`, para armar promedios parciales. */
function blur(a: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(a.length);
  const out = new Float32Array(a.length);
  const pass = (s: Float32Array, d: Float32Array, n: number, step: number, lines: number, jump: number) => {
    for (let l = 0; l < lines; l++) {
      const o = l * jump;
      let sum = 0;
      for (let i = 0; i <= Math.min(r, n - 1); i++) sum += s[o + i * step]!;
      for (let i = 0; i < n; i++) {
        d[o + i * step] = sum;
        if (i + r + 1 < n) sum += s[o + (i + r + 1) * step]!;
        if (i - r >= 0) sum -= s[o + (i - r) * step]!;
      }
    }
  };
  pass(a, tmp, w, 1, h, w);
  pass(tmp, out, h, w, w, 1);
  return out;
}

/**
 * Iguala el color del relleno al de la foto en la costura: mide la diferencia media entre una franja de
 * afuera y otra de adentro, y la corrige cada vez menos hacia el centro. Es suave y tiene tope, para no
 * confundir un cambio real (un objeto que termina en el borde) con un error de color.
 */
export function matchColor(low: Float32Array, hole: Uint8Array, lw: number, lh: number, max = 14): void {
  const n = lw * lh;
  const band = 3;
  const inside = distanceToMask(
    hole.map((v) => 1 - v),
    lw,
    lh,
  );
  const outside = distanceToMask(hole, lw, lh);
  const wi = new Float32Array(n);
  const wo = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (hole[i] && inside[i]! <= band) wi[i] = 1;
    if (!hole[i] && outside[i]! <= band) wo[i] = 1;
  }
  const radius = 12;
  const si = blur(wi, lw, lh, radius);
  const so = blur(wo, lw, lh, radius);
  const v = new Float32Array(n);
  const seam = new Float32Array(n);
  const far = 40;
  const sw = blur(wi, lw, lh, far);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) v[i] = low[i * 3 + c]! * wi[i]!;
    const a = blur(v, lw, lh, radius);
    for (let i = 0; i < n; i++) v[i] = low[i * 3 + c]! * wo[i]!;
    const b = blur(v, lw, lh, radius);
    for (let i = 0; i < n; i++) {
      const d = wi[i] && so[i]! > 0.5 && si[i]! > 0.5 ? b[i]! / so[i]! - a[i]! / si[i]! : 0;
      seam[i] = Math.abs(d) > 2.5 * max ? 0 : Math.max(-max, Math.min(max, d));
    }
    // De la costura hacia adentro.
    const near = blur(seam, lw, lh, radius);
    const wide = blur(seam, lw, lh, far);
    for (let i = 0; i < n; i++) {
      if (!hole[i]) continue;
      const t = Math.min(1, inside[i]! / radius);
      const e = (si[i]! > 0.5 ? near[i]! / si[i]! : 0) * (1 - t) + (sw[i]! > 0.5 ? wide[i]! / sw[i]! : 0) * t;
      low[i * 3 + c] = Math.max(0, Math.min(255, low[i * 3 + c]! + e * Math.exp(-inside[i]! / 30)));
    }
  }
}

export interface Twins {
  /** Índice del lugar parecido; −1 = ninguno. */
  at: Int32Array;
  /** 0..1: qué tan parecido es. */
  trust: Float32Array;
}

/**
 * Para cada píxel del hueco (ya rellenado), el lugar de la foto que más se le parece.
 * PatchMatch sobre la imagen chica, sin cambiarla.
 */
export function findTwins(low: Float32Array, hole: Uint8Array, lw: number, lh: number): Twins {
  const R = 3;
  const twin = new Int32Array(lw * lh).fill(-1);
  const dist = new Float32Array(lw * lh);
  const trust = new Float32Array(lw * lh);
  const near = distanceSquare(hole, lw, lh, R);
  const ok = (x: number, y: number) => x >= R && y >= R && x < lw - R && y < lh - R && !near[y * lw + x];
  const sources: number[] = [];
  const targets: number[] = [];
  for (let y = 0; y < lh; y++)
    for (let x = 0; x < lw; x++) {
      if (ok(x, y)) sources.push(y * lw + x);
      if (hole[y * lw + x]) targets.push(y * lw + x);
    }
  if (sources.length < 32 || !targets.length) return { at: twin, trust };
  const rng = makeRng(20240607);
  const cost = (px: number, py: number, qx: number, qy: number, best: number): number => {
    let s = 0;
    for (let dy = Math.max(-R, -py); dy <= Math.min(R, lh - 1 - py); dy++) {
      for (let dx = Math.max(-R, -px); dx <= Math.min(R, lw - 1 - px); dx++) {
        const a = ((py + dy) * lw + px + dx) * 3;
        const b = ((qy + dy) * lw + qx + dx) * 3;
        const r = low[a]! - low[b]!;
        const g = low[a + 1]! - low[b + 1]!;
        const l = low[a + 2]! - low[b + 2]!;
        s += r * r + g * g + l * l;
      }
      if (s >= best) return s;
    }
    return s;
  };
  for (const p of targets) {
    const q = sources[(rng() * sources.length) | 0]!;
    twin[p] = q;
    dist[p] = cost(p % lw, (p / lw) | 0, q % lw, (q / lw) | 0, Infinity);
  }
  const attempt = (p: number, px: number, py: number, qx: number, qy: number) => {
    if (!ok(qx, qy) || twin[p] === qy * lw + qx) return;
    const d = cost(px, py, qx, qy, dist[p]!);
    if (d < dist[p]!) {
      dist[p] = d;
      twin[p] = qy * lw + qx;
    }
  };
  for (let it = 0; it < 5; it++) {
    const s = it & 1 ? 1 : -1;
    for (let k = 0; k < targets.length; k++) {
      const p = targets[s < 0 ? k : targets.length - 1 - k]!;
      const px = p % lw;
      const py = (p / lw) | 0;
      if (px + s >= 0 && px + s < lw && twin[p + s]! >= 0) {
        const q = twin[p + s]!;
        attempt(p, px, py, (q % lw) - s, (q / lw) | 0);
      }
      if (py + s >= 0 && py + s < lh && twin[p + s * lw]! >= 0) {
        const q = twin[p + s * lw]!;
        attempt(p, px, py, q % lw, ((q / lw) | 0) - s);
      }
      const q = twin[p]!;
      for (let r = Math.max(lw, lh); r >= 1; r >>= 1)
        attempt(
          p,
          px,
          py,
          (q % lw) + Math.round((rng() * 2 - 1) * r),
          ((q / lw) | 0) + Math.round((rng() * 2 - 1) * r),
        );
    }
  }
  const N = (2 * R + 1) ** 2 * 3;
  for (const p of targets) trust[p] = Math.exp(-dist[p]! / N / (2 * 22 ** 2));
  return { at: twin, trust };
}

/** 1 donde hay hueco a r píxeles o menos (ventana cuadrada). */
function distanceSquare(hole: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const s = blur(Float32Array.from(hole), w, h, r);
  return Uint8Array.from(s, (v) => (v > 0.5 ? 1 : 0));
}

/**
 * Agranda el relleno a la definición de la foto. A la versión suave se le suma el detalle fino (lo que se
 * pierde al achicar) del lugar más parecido de la misma foto: la forma la pone la IA y la textura, la foto.
 */
export function upscale(
  hi: ArrayLike<number>,
  hole: Uint8Array,
  w: number,
  h: number,
  low: Float32Array,
  lw: number,
  lh: number,
  twins: Twins | null,
  area: Area,
): RGBA {
  const kx = lw / w;
  const ky = lh / h;
  const out = new Uint8ClampedArray(area.w * area.h * 4);
  const px = [0, 0, 0];
  /** Valor suave en un punto de la foto. */
  const smooth = (X: number, Y: number): void => {
    const fx = Math.max(0, Math.min(lw - 1, (X + 0.5) * kx - 0.5));
    const fy = Math.max(0, Math.min(lh - 1, (Y + 0.5) * ky - 0.5));
    const x0 = fx | 0;
    const y0 = fy | 0;
    const x1 = Math.min(lw - 1, x0 + 1);
    const y1 = Math.min(lh - 1, y0 + 1);
    const u = fx - x0;
    const v = fy - y0;
    for (let c = 0; c < 3; c++)
      px[c] =
        (low[(y0 * lw + x0) * 3 + c]! * (1 - u) + low[(y0 * lw + x1) * 3 + c]! * u) * (1 - v) +
        (low[(y1 * lw + x0) * 3 + c]! * (1 - u) + low[(y1 * lw + x1) * 3 + c]! * u) * v;
  };
  for (let y = 0; y < area.h; y++)
    for (let x = 0; x < area.w; x++) {
      const X = area.x + x;
      const Y = area.y + y;
      if (!hole[Y * w + X]) continue;
      const o = (y * area.w + x) * 4;
      smooth(X, Y);
      let r = px[0]!;
      let g = px[1]!;
      let b = px[2]!;
      if (twins) {
        const lx = Math.min(lw - 1, ((X + 0.5) * kx) | 0);
        const ly = Math.min(lh - 1, ((Y + 0.5) * ky) | 0);
        const l = ly * lw + lx;
        const q = twins.at[l]!;
        if (q >= 0) {
          const sx = X + Math.round(((q % lw) - lx) / kx);
          const sy = Y + Math.round((((q / lw) | 0) - ly) / ky);
          if (sx >= 0 && sy >= 0 && sx < w && sy < h && !hole[sy * w + sx]) {
            smooth(sx, sy);
            const i = (sy * w + sx) * 4;
            // Donde coincide bien se usa bastante del píxel real; donde no, solo su detalle fino.
            const t = 0.75 * twins.trust[l]!;
            r = r * (1 - t) + hi[i]! - px[0]! * (1 - t);
            g = g * (1 - t) + hi[i + 1]! - px[1]! * (1 - t);
            b = b * (1 - t) + hi[i + 2]! - px[2]! * (1 - t);
          }
        }
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  return out;
}

/**
 * Alfa del parche: entero sobre la marca y casi todo el margen, y se funde en el último tramo.
 * Fuera del margen queda en 0: esos píxeles de la foto no cambian.
 */
export function featherPatch(patch: RGBA, mask: Uint8Array, w: number, h: number, grow: number): void {
  const d = distanceToMask(mask, w, h);
  const ramp = Math.max(1.5, Math.min(8, grow * 0.5));
  for (let i = 0; i < d.length; i++) {
    const t = Math.max(0, Math.min(1, (grow + 0.5 - d[i]!) / ramp));
    patch[i * 4 + 3] = Math.round(patch[i * 4 + 3]! * t * t * (3 - 2 * t));
  }
}

/** Proporción de píxeles transparentes entre los conocidos: con mucha transparencia no sirve el modelo (solo ve RGB). */
export function transparency(rgba: ArrayLike<number>, hole: Uint8Array): number {
  let n = 0;
  let t = 0;
  for (let i = 0; i < hole.length; i++) {
    if (hole[i]) continue;
    n++;
    if (rgba[i * 4 + 3]! < 250) t++;
  }
  return n ? t / n : 0;
}
