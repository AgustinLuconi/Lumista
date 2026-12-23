import { describe, expect, it } from 'vitest';
import {
  cropMask,
  distanceToMask,
  featherBlend,
  inpaintCore,
  makeRng,
  maskFromRGBA,
  shrinkMask,
  workRegion,
} from './patchmatch';

/** Imagen RGBA gris generada por una función. */
function makeImage(w: number, h: number, f: (x: number, y: number) => number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = f(x, y);
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
  return d;
}

function rectMask(w: number, h: number, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const m = new Uint8Array(w * h);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) m[y * w + x] = 1;
  return m;
}

/** Error medio absoluto (canal rojo) dentro de la máscara. */
function holeError(out: Uint8ClampedArray, truth: Uint8ClampedArray, m: Uint8Array): number {
  let s = 0;
  let n = 0;
  for (let p = 0; p < m.length; p++)
    if (m[p]) {
      s += Math.abs(out[p * 4]! - truth[p * 4]!);
      n++;
    }
  return s / n;
}

describe('utilidades', () => {
  it('makeRng es determinista y queda en [0, 1)', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('distanceToMask mide la distancia al hueco', () => {
    const m = new Uint8Array(5 * 5);
    m[12] = 1; // centro
    const d = distanceToMask(m, 5, 5);
    expect(d[12]).toBe(0);
    expect(d[13]).toBe(1);
    expect(d[14]).toBe(2);
    expect(d[18]).toBeCloseTo(Math.SQRT2);
  });

  it('maskFromRGBA marca píxeles claros y opacos y devuelve el rectángulo', () => {
    const w = 6;
    const h = 4;
    const d = new Uint8ClampedArray(w * h * 4);
    const set = (x: number, y: number, v: number, a = 255) => d.set([v, v, v, a], (y * w + x) * 4);
    set(1, 1, 255);
    set(4, 2, 200);
    set(5, 3, 255, 0); // transparente: no cuenta
    set(0, 0, 60); // oscuro: no cuenta
    const { mask, box } = maskFromRGBA(d, w, h);
    expect(box).toEqual({ x0: 1, y0: 1, x1: 4, y1: 2 });
    expect([...mask].reduce((a, b) => a + b, 0)).toBe(2);
    expect(maskFromRGBA(new Uint8ClampedArray(16), 2, 2).box).toBeNull();
  });

  it('workRegion agrega margen sin salirse de la imagen', () => {
    expect(workRegion({ x0: 10, y0: 10, x1: 19, y1: 19 }, 100, 100)).toEqual({ x: 0, y: 0, w: 44, h: 44 });
    const r = workRegion({ x0: 500, y0: 500, x1: 899, y1: 599 }, 1000, 800);
    expect(r).toEqual({ x: 100, y: 100, w: 900, h: 700 });
  });

  it('cropMask y shrinkMask conservan el hueco', () => {
    const m = rectMask(10, 10, 3, 3, 3, 3);
    const c = cropMask(m, 10, { x: 2, y: 2, w: 4, h: 4 });
    expect(c[1 * 4 + 1]).toBe(1);
    const s = shrinkMask(m, 10, 10, 3, 3);
    expect([...s].reduce((a, b) => a + b, 0)).toBe(1);
    expect(s[0 * 3 + 0]).toBe(1);
  });

  it('featherBlend usa el relleno adentro y deja igual lo lejano', () => {
    const w = 20;
    const h = 1;
    const dst = makeImage(w, h, () => 0);
    const filled = makeImage(w, h, () => 200);
    const m = rectMask(w, h, 0, 0, 2, 0);
    featherBlend(dst, filled, m, w, h, 4);
    expect(dst[0]).toBe(200);
    expect(dst[3 * 4]).toBe(200); // a 1 px: todavía relleno
    expect(dst[4 * 4]).toBeGreaterThan(0);
    expect(dst[4 * 4]).toBeLessThan(200);
    expect(dst[10 * 4]).toBe(0);
  });
});

describe('inpaintCore', () => {
  it('rellena un hueco en un color liso con ese color', async () => {
    const w = 48;
    const h = 48;
    const img = makeImage(w, h, () => 120);
    const m = rectMask(w, h, 18, 18, 29, 29);
    const out = await inpaintCore({ width: w, height: h, data: img, mask: m, dilate: 2 });
    expect(holeError(out, img, m)).toBeLessThan(1);
  });

  it('continúa las rayas verticales a través del hueco', async () => {
    const w = 64;
    const h = 64;
    const truth = makeImage(w, h, (x) => (Math.floor(x / 4) % 2 ? 220 : 30));
    const data = new Uint8ClampedArray(truth);
    const m = rectMask(w, h, 26, 24, 37, 39);
    // el hueco viene "sucio" (un objeto rojo encima): no debe influir
    for (let p = 0; p < m.length; p++) if (m[p]) data.set([255, 0, 0, 255], p * 4);
    const progress: number[] = [];
    const out = await inpaintCore(
      { width: w, height: h, data, mask: m, dilate: 0 },
      { onProgress: (f) => progress.push(f) },
    );
    expect(holeError(out, truth, m)).toBeLessThan(20);
    // fuera del hueco no cambia nada
    for (let p = 0; p < m.length; p++) if (!m[p]) expect(out[p * 4]).toBe(truth[p * 4]);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.at(-1)).toBeLessThan(1);
  });

  it('continúa una línea horizontal (horizonte) por encima del hueco', async () => {
    const w = 80;
    const h = 60;
    const truth = makeImage(w, h, (_x, y) => (y < 30 ? 200 : 60));
    const m = rectMask(w, h, 30, 22, 49, 37);
    const data = new Uint8ClampedArray(truth);
    for (let p = 0; p < m.length; p++) if (m[p]) data.set([0, 0, 255, 255], p * 4);
    const out = await inpaintCore({ width: w, height: h, data, mask: m, dilate: 1 });
    expect(holeError(out, truth, m)).toBeLessThan(15);
  });

  it('plan B del hilo principal: cede el control entre pasos', async () => {
    const img = makeImage(40, 40, (x, y) => (x + y) * 3);
    let pauses = 0;
    const pause = () => {
      pauses++;
      return Promise.resolve();
    };
    await inpaintCore(
      { width: 40, height: 40, data: img, mask: rectMask(40, 40, 15, 15, 24, 24) },
      { pause },
    );
    expect(pauses).toBeGreaterThan(2);
  });

  it('devuelve la misma imagen si no hay hueco', async () => {
    const img = makeImage(20, 20, (x, y) => x * 5 + y);
    const out = await inpaintCore({ width: 20, height: 20, data: img, mask: new Uint8Array(400) });
    expect([...out]).toEqual([...img]);
  });

  it('avisa si no queda imagen alrededor para copiar', async () => {
    const img = makeImage(12, 12, () => 0);
    const m = rectMask(12, 12, 0, 0, 11, 11);
    await expect(inpaintCore({ width: 12, height: 12, data: img, mask: m })).rejects.toThrow(
      /No hay suficiente/,
    );
  });
});
