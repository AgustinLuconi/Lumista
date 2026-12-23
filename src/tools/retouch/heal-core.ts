// Corrector: copia textura de otro lado y le ajusta el tono con una membrana, para que no quede borde.
// Sin DOM: corre igual en la página, en un worker y en las pruebas.
import { HOLE, KNOWN, VOID, solveMembrane } from './membrane';
import { findPatch, grainMap, type PatchImage } from './patch-search';

export interface HealInput {
  w: number;
  h: number;
  /** Zona de trabajo (RGBA): lo pintado más lo que lo rodea. */
  data: Uint8ClampedArray;
  /** Cuánto se pintó cada píxel, 0..255. */
  mask: Uint8Array;
  /** Con origen: la misma zona ya corrida al origen (RGBA). Sin esto, el origen se busca solo. */
  source?: Uint8ClampedArray;
}

/** Píxeles alrededor de lo pintado que hacen falta para buscar de dónde copiar. */
export function healMargin(mask: Uint8Array, w: number, h: number): number {
  return reachFor(thickness(mask, w, h)) + 8;
}
const reachFor = (thick: number) => Math.round(Math.min(700, Math.max(40, thick * 2.5 + 24)));

const MIN = 8;

/** Ancho de lo pintado en su parte más gruesa (distancia aproximada al borde, por dos). */
function thickness(mask: Uint8Array, w: number, h: number): number {
  const W = w + 2;
  const d = new Float32Array(W * (h + 2));
  let max = 0;
  for (let y = 1; y <= h; y++)
    for (let x = 1; x <= w; x++) {
      const i = y * W + x;
      if (mask[(y - 1) * w + x - 1]! < MIN) continue;
      d[i] = Math.min(d[i - 1]! + 1, d[i - W]! + 1, d[i - W - 1]! + 1.41, d[i - W + 1]! + 1.41);
    }
  for (let y = h; y >= 1; y--)
    for (let x = w; x >= 1; x--) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i]!, d[i + 1]! + 1, d[i + W]! + 1, d[i + W + 1]! + 1.41, d[i + W - 1]! + 1.41);
      if (d[i]! > max) max = d[i]!;
    }
  return max * 2;
}

/** Parte un trazo largo en tramos: cada uno busca su propio origen (una arruga cruza zonas distintas). */
function split(hole: Int32Array, w: number, size: number): Int32Array[] {
  const seeds = [hole[0]!];
  const near = new Float32Array(hole.length).fill(Infinity);
  const label = new Uint16Array(hole.length);
  for (let s = 0; s < seeds.length && s < 400; s++) {
    const sx = seeds[s]! % w;
    const sy = Math.floor(seeds[s]! / w);
    let far = 0;
    let at = 0;
    for (let i = 0; i < hole.length; i++) {
      const x = hole[i]! % w;
      const d = Math.hypot(x - sx, (hole[i]! - x) / w - sy);
      if (d < near[i]!) {
        near[i] = d;
        label[i] = s;
      }
      if (near[i]! > far) {
        far = near[i]!;
        at = i;
      }
    }
    if (far > size) seeds.push(hole[at]!);
  }
  return seeds.map((_, s) => hole.filter((_v, i) => label[i] === s)).filter((c) => c.length);
}

/** Mediana y dispersión robusta. */
function spread(v: number[]): [number, number] {
  const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]!;
  const m = mid(v);
  return [m, mid(v.map((x) => Math.abs(x - m))) * 1.48];
}

/**
 * Devuelve la zona ya corregida (RGBA, sin premultiplicar): el alfa dice cuánto reemplazar.
 */
export function heal({ w, h, data, mask, source }: HealInput): Uint8ClampedArray<ArrayBuffer> {
  const N = w * h;
  const out = new Uint8ClampedArray(N * 4);
  const rgb = new Float32Array(N * 3);
  const kind = new Uint8Array(N);
  const list: number[] = [];
  for (let i = 0; i < N; i++) {
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = data[i * 4 + c]!;
    const usable = data[i * 4 + 3]! >= MIN;
    if (mask[i]! >= MIN && (source ? source[i * 4 + 3]! >= MIN : true)) {
      kind[i] = HOLE;
      list.push(i);
    } else kind[i] = usable && mask[i]! < MIN ? KNOWN : VOID;
  }
  if (!list.length) return out;
  const hole = Int32Array.from(list);

  if (source) {
    fill({ rgb, kind, w, h }, hole, 2, false, {
      at: (i, c) => source[i * 4 + c]!,
      ok: (i) => source[i * 4 + 3]! >= MIN,
    });
  } else {
    const thick = thickness(mask, w, h);
    const reach = reachFor(thick);
    const parts = split(hole, w, Math.max(24, thick * 2.2));
    // Los orígenes salen siempre de la imagen original, nunca de lo ya corregido.
    const im: PatchImage = { w, h, rgb: rgb.slice(), kind: kind.slice(), grain: grainMap(rgb, w, h) };
    const band = Math.round(Math.min(12, Math.max(3, thick * 0.2)));
    const blur = Math.round(Math.min(3, Math.max(1, thick / 12)));
    while (parts.length) {
      // Primero el tramo con más contorno conocido.
      let pick = 0;
      let best = -1;
      let ring: Int32Array = new Int32Array();
      parts.forEach((p, i) => {
        const r = ringOf(kind, w, h, p, band);
        const score = r.length / Math.sqrt(p.length);
        if (score > best) [pick, best, ring] = [i, score, r];
      });
      const part = parts.splice(pick, 1)[0]!;
      const o = findPatch(im, part, ring, reach);
      const a = im.rgb;
      const off = o ? o.dy * w + o.dx : 0;
      const inside = (v: number, n: number) => v >= 0 && v < n;
      fill({ rgb, kind, w, h }, part, blur, true, {
        at: o ? (i, c) => a[(i + off) * 3 + c]! : () => 0,
        ok: (i) =>
          !o ||
          (inside((i % w) + o.dx, w) && inside(Math.floor(i / w) + o.dy, h) && im.kind[i + off] === KNOWN),
      });
      if (!o) addGrain(rgb, im.grain, part, ring);
    }
  }
  for (const i of hole) {
    // Un borde apenas difuso: alcanza porque la membrana ya empareja, y no deja restos de la mancha.
    const t = Math.min(1, mask[i]! / 90);
    for (let c = 0; c < 3; c++) out[i * 4 + c] = rgb[i * 3 + c]!;
    out[i * 4 + 3] = 255 * t * t * (3 - 2 * t);
  }
  return out;
}

/** Píxeles conocidos a menos de `band` del tramo. */
function ringOf(kind: Uint8Array, w: number, h: number, part: Int32Array, band: number): Int32Array {
  const seen = new Set<number>();
  let front: Iterable<number> = part;
  for (let k = 0; k < band; k++) {
    const next: number[] = [];
    for (const i of front) {
      const x = i % w;
      const y = (i - x) / w;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        y > 0 ? i - w : -1,
        y < h - 1 ? i + w : -1,
      ])
        if (j >= 0 && kind[j] === KNOWN && !seen.has(j)) {
          seen.add(j);
          next.push(j);
        }
    }
    front = next;
  }
  return Int32Array.from(seen);
}

interface Work {
  rgb: Float32Array;
  kind: Uint8Array;
  w: number;
  h: number;
}
/** De dónde sale la textura: valor de cada canal y si ese lugar existe. */
interface Source {
  at(i: number, c: number): number;
  ok(i: number): boolean;
}

/** Copia el origen en `part` y le suma la membrana de la diferencia que hay en el contorno. */
function fill({ rgb, kind, w, h }: Work, part: Int32Array, blur: number, robust: boolean, src: Source): void {
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (const i of part) {
    const x = i % w;
    const y = (i - x) / w;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const m = blur + 1;
  x0 = Math.max(0, x0 - m);
  y0 = Math.max(0, y0 - m);
  x1 = Math.min(w - 1, x1 + m);
  y1 = Math.min(h - 1, y1 + m);
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  const k = new Uint8Array(W * H);
  const d = new Float32Array(W * H * 3);
  const mine = new Uint8Array(W * H);
  for (const i of part) mine[(Math.floor(i / w) - y0) * W + (i % w) - x0] = 1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y + y0) * w + x + x0;
      const j = y * W + x;
      if (mine[j]) k[j] = HOLE;
      else if (kind[i] === KNOWN && src.ok(i)) {
        k[j] = KNOWN;
        for (let c = 0; c < 3; c++) d[j * 3 + c] = rgb[i * 3 + c]! - src.at(i, c);
      }
    }
  // Solo importan los conocidos pegados al hueco; se promedian con sus vecinos para no arrastrar ruido.
  const edge: number[] = [];
  const mean: number[] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const j = y * W + x;
      if (k[j] !== KNOWN) continue;
      const touches =
        (x > 0 && k[j - 1] === HOLE) ||
        (x < W - 1 && k[j + 1] === HOLE) ||
        (y > 0 && k[j - W] === HOLE) ||
        (y < H - 1 && k[j + W] === HOLE);
      if (!touches) continue;
      const s = [0, 0, 0];
      let n = 0;
      for (let v = Math.max(0, y - blur); v <= Math.min(H - 1, y + blur); v++)
        for (let u = Math.max(0, x - blur); u <= Math.min(W - 1, x + blur); u++) {
          const q = v * W + u;
          if (k[q] !== KNOWN) continue;
          n++;
          for (let c = 0; c < 3; c++) s[c]! += d[q * 3 + c]!;
        }
      edge.push(j);
      mean.push(s[0]! / n, s[1]! / n, s[2]! / n);
    }
  if (robust && edge.length > 8)
    for (let c = 0; c < 3; c++) {
      // Si quedó un resto de mancha fuera de lo pintado, que no oscurezca lo de adentro.
      const [mid, dev] = spread(edge.map((_, i) => mean[i * 3 + c]!));
      const lim = Math.max(10, dev * 4);
      for (let i = 0; i < edge.length; i++)
        mean[i * 3 + c] = Math.min(mid + lim, Math.max(mid - lim, mean[i * 3 + c]!));
    }
  for (let j = 0; j < k.length; j++) if (k[j] === KNOWN) k[j] = VOID;
  edge.forEach((j, i) => {
    k[j] = KNOWN;
    for (let c = 0; c < 3; c++) d[j * 3 + c] = mean[i * 3 + c]!;
  });
  solveMembrane(k, d, W, H);
  for (const i of part) {
    const j = (Math.floor(i / w) - y0) * W + (i % w) - x0;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.min(255, Math.max(0, src.at(i, c) + d[j * 3 + c]!));
    kind[i] = KNOWN;
  }
}

/** Sin lugar de donde copiar: al menos el mismo grano que el contorno, para que no quede plástico. */
function addGrain(rgb: Float32Array, grain: Float32Array, part: Int32Array, ring: Int32Array): void {
  if (!ring.length) return;
  const g = Array.from(ring, (i) => grain[i]!).sort((a, b) => a - b);
  const amp = Math.sqrt(g[g.length >> 1]!) * 1.3;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const i of part) {
    const n = (rnd() + rnd()) * amp;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.min(255, Math.max(0, rgb[i * 3 + c]! + n));
  }
}
