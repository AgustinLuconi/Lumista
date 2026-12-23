import { heal, healMargin } from './heal-core';
import { HOLE, KNOWN, solveMembrane } from './membrane';
import { findPatch, grainMap } from './patch-search';
import { applyLight, toneCurve } from './tone';

let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = (amp: number) => (rnd() + rnd() + rnd() - 1.5) * amp;

/** Degradado con grano, como una mejilla. */
function skin(
  w: number,
  h: number,
  amp = 6,
): { data: Uint8ClampedArray; clean: (x: number, y: number) => number[] } {
  const clean = (x: number, y: number) => [
    200 + (x / w) * 30 - (y / h) * 20,
    150 + (x / w) * 25 - (y / h) * 30,
    120 + (x / w) * 20 - (y / h) * 30,
  ];
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = noise(amp);
      clean(x, y).forEach((v, c) => (data[(y * w + x) * 4 + c] = v + n));
      data[(y * w + x) * 4 + 3] = 255;
    }
  return { data, clean };
}
const disc = (w: number, h: number, cx: number, cy: number, r: number) =>
  Uint8Array.from({ length: w * h }, (_, i) =>
    Math.hypot((i % w) - cx, Math.floor(i / w) - cy) <= r ? 255 : 0,
  );

describe('membrana', () => {
  const run = (f: (x: number, y: number) => number, n: number) => {
    const mask = disc(n, n, n / 2, n / 2, n * 0.42);
    const kind = Uint8Array.from(mask, (m) => (m ? HOLE : KNOWN));
    const val = new Float32Array(n * n * 3);
    for (let i = 0; i < n * n; i++)
      for (let c = 0; c < 3; c++) val[i * 3 + c] = mask[i] ? 0 : f(i % n, Math.floor(i / n)) * (c + 1);
    solveMembrane(kind, val, n, n);
    let worst = 0;
    for (let i = 0; i < n * n; i++)
      worst = Math.max(worst, Math.abs(val[i * 3]! - f(i % n, Math.floor(i / n))));
    return worst;
  };
  it('reproduce superficies armónicas, chicas y grandes', () => {
    for (const n of [20, 61, 300]) {
      expect(run((x, y) => 50 + (100 * x) / n - (40 * y) / n, n)).toBeLessThan(0.6);
      expect(run((x, y) => ((x - n / 2) ** 2 - (y - n / 2) ** 2) / ((n * n) / 200), n)).toBeLessThan(0.6);
    }
  });
});

describe('búsqueda de origen', () => {
  it('continúa las rayas del fondo y esquiva otra mancha', () => {
    const [w, h] = [160, 160];
    const rgb = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) rgb.fill((i % w) % 20 < 10 ? 80 : 160, i * 3, i * 3 + 3);
    // Otra mancha justo donde también coincidiría el contorno.
    const other = disc(w, h, 80, 40, 6);
    other.forEach((m, i) => m && rgb.fill(0, i * 3, i * 3 + 3));
    const mask = disc(w, h, 80, 80, 10);
    const kind = Uint8Array.from(mask, (m) => (m ? HOLE : KNOWN));
    const hole = Int32Array.from([...mask.keys()].filter((i) => mask[i]));
    const wide = disc(w, h, 80, 80, 14);
    const ring = Int32Array.from([...wide.keys()].filter((i) => wide[i] && !mask[i]));
    const o = findPatch({ w, h, rgb, kind, grain: grainMap(rgb, w, h) }, hole, ring, 60)!;
    expect(Math.abs(o.dx % 20)).toBe(0);
    expect(Math.hypot(o.dx, o.dy + 40)).toBeGreaterThan(15);
  });
});

describe('corrector', () => {
  const [w, h, cx, cy] = [220, 200, 110, 100];
  const spotted = (r: number) => {
    const s = skin(w, h);
    const before = s.data.slice();
    disc(w, h, cx, cy, r).forEach((m, i) => m && s.data.set([60, 35, 30], i * 4));
    return { ...s, before };
  };
  const blend = (a: Uint8ClampedArray, b: Uint8ClampedArray) =>
    a.map((v, i) => (i % 4 === 3 ? 255 : v + ((b[i]! - v) * b[i - (i % 4) + 3]!) / 255));

  it('borra una mancha sobre un degradado con grano, sin borde y con el mismo grano', () => {
    const { data, clean } = spotted(12);
    const mask = disc(w, h, cx, cy, 16);
    const res = blend(data, heal({ w, h, data, mask }));
    const mean = (r0: number, r1: number) => {
      const e = [0, 0, 0];
      let v = 0;
      let n = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d < r0 || d >= r1) continue;
          n++;
          clean(x, y).forEach((k, c) => {
            e[c]! += res[(y * w + x) * 4 + c]! - k;
            if (!c) v += (res[(y * w + x) * 4]! - k) ** 2;
          });
        }
      return { e: e.map((x) => x / n), dev: Math.sqrt(v / n) };
    };
    // Tono correcto en el centro, cerca del borde y a cada lado de él.
    for (const [a, b] of [
      [0, 6],
      [6, 12],
      [12, 16],
      [14, 17],
      [16, 19],
    ] as const)
      for (const e of mean(a, b).e) expect(Math.abs(e)).toBeLessThan(1.6);
    expect(mean(0, 14).dev / mean(20, 40).dev).toBeGreaterThan(0.75);
    expect(mean(0, 14).dev / mean(20, 40).dev).toBeLessThan(1.35);
  });

  it('un trazo que deja asomar parte de la mancha no ensucia lo de adentro', () => {
    const { data, clean } = spotted(12);
    const mask = disc(w, h, cx + 3, cy, 14);
    const r = heal({ w, h, data, mask });
    const i = cy * w + cx + 4;
    expect(Math.abs(r[i * 4]! - clean(cx + 4, cy)[0]!)).toBeLessThan(14);
  });

  it('corrige un trazo largo y no toca lo que no se pintó', () => {
    const { data, before } = spotted(0);
    const mask = new Uint8Array(w * h);
    for (let x = 30; x < 190; x++)
      for (let y = -3; y <= 3; y++) {
        const i = (Math.round(100 + 20 * Math.sin(x / 25)) + y) * w + x;
        mask[i] = 255;
        if (Math.abs(y) < 2) data.set([40, 30, 30], i * 4);
      }
    const r = heal({ w, h, data, mask });
    let err = 0;
    let n = 0;
    mask.forEach((m, i) => {
      if (!m) return expect(r[i * 4 + 3]).toBe(0);
      err += Math.abs(r[i * 4]! - before[i * 4]!);
      n++;
    });
    expect(err / n).toBeLessThan(6);
  });

  it('con origen usa esa textura pero con el tono del destino', () => {
    const { data, clean } = spotted(10);
    // Origen mucho más oscuro y azulado.
    const source = skin(w, h).data.map((v, i) => (i % 4 === 3 ? 255 : v * 0.5 + (i % 4 === 2 ? 40 : 0)));
    const r = heal({ w, h, data, mask: disc(w, h, cx, cy, 15), source });
    const s = [0, 0, 0];
    let n = 0;
    for (let y = cy - 8; y <= cy + 8; y++)
      for (let x = cx - 8; x <= cx + 8; x++, n++)
        for (let c = 0; c < 3; c++) s[c]! += r[(y * w + x) * 4 + c]! - clean(x, y)[c]!;
    for (const v of s) expect(Math.abs(v / n)).toBeLessThan(3);
  });

  it('sin lugar de donde copiar rellena suave igual', () => {
    const { data } = skin(40, 40);
    const r = heal({ w: 40, h: 40, data, mask: disc(40, 40, 20, 20, 17) });
    expect(r[(20 * 40 + 20) * 4]).toBeGreaterThan(180);
    expect(r[(20 * 40 + 20) * 4 + 3]).toBe(255);
  });

  it('es rápido: 60 px en su ventana', () => {
    const m0 = disc(60, 60, 30, 30, 30);
    const m = healMargin(m0, 60, 60);
    const n = 60 + 2 * m;
    const { data } = skin(n, n);
    const t = performance.now();
    heal({ w: n, h: n, data, mask: disc(n, n, n / 2, n / 2, 30) });
    // Holgado a propósito: las máquinas de CI son lentas.
    expect(performance.now() - t).toBeLessThan(1000);
    if (process.env.MEDIR) console.log('60 px', performance.now() - t, n);
  });
});

describe('luz', () => {
  it('las curvas son crecientes y van para el lado correcto', () => {
    for (const range of ['shadows', 'mids', 'highlights'] as const)
      for (const kind of ['dodge', 'burn'] as const) {
        let prev = -1;
        for (let i = 0; i <= 255; i++) {
          const v = toneCurve(i / 255, kind, range);
          expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
          if (kind === 'dodge') expect(v).toBeGreaterThanOrEqual(i / 255 - 1e-9);
          else expect(v).toBeLessThanOrEqual(i / 255 + 1e-9);
          prev = v;
        }
      }
    const gain = (l: number, r: 'shadows' | 'highlights') => toneCurve(l, 'dodge', r) - l;
    expect(gain(0.2, 'shadows')).toBeGreaterThan(gain(0.8, 'shadows') * 3);
    expect(gain(0.7, 'highlights')).toBeGreaterThan(gain(0.2, 'highlights') * 3);
  });
  it('mantiene el matiz, no satura canales de golpe y no toca el alfa', () => {
    const px = Uint8ClampedArray.from([200, 140, 110, 120]);
    applyLight(px, 'dodge', 'mids');
    expect(px[0]).toBeGreaterThan(200);
    expect(px[0]! > px[1]! && px[1]! > px[2]!).toBe(true);
    expect(px[3]).toBe(120);
    const red = Uint8ClampedArray.from([250, 20, 20, 255]);
    applyLight(red, 'dodge', 'mids');
    expect(red[1]).toBeGreaterThan(20);
    const gray = Uint8ClampedArray.from([200, 140, 110, 255]);
    applyLight(gray, 'desaturate', 'mids');
    expect(Math.max(gray[0]!, gray[1]!, gray[2]!) - Math.min(gray[0]!, gray[1]!, gray[2]!)).toBeLessThan(2);
    const more = Uint8ClampedArray.from([150, 130, 120, 255]);
    applyLight(more, 'saturate', 'mids');
    expect(more[0]! - more[2]!).toBeGreaterThan(40);
  });
});
