import { describe, expect, it } from 'vitest';
import { applyAdjustment } from './apply';
import { FLAT_LEVELS, basic, bw, curves, defaultAdjustment, hsl, identityLut, levels } from './defaults';
import { filterMargin, runFilter, type FilterParams } from './filters';
import { autoBasic, autoLevels, histogram, percentile } from './histogram';
import { rangeWeight } from './hsl';
import { parseCube } from './lut';
import { PRESETS, presetLut } from './presets';
import { curveFn, levelsFn } from './tone';
import type { Adjustment, BasicAdj } from './types';

type RGB = [number, number, number];
const run = (adj: Adjustment, ...px: RGB[]): RGB[] => {
  const d = new Uint8ClampedArray(px.flatMap((p) => [...p, 200]));
  applyAdjustment(d, adj);
  return px.map((_, i) => {
    expect(d[i * 4 + 3]).toBe(200);
    return [d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!];
  });
};
/** Muestra de colores que recorre todo el cubo. */
const sample = (): Uint8ClampedArray => {
  const d = new Uint8ClampedArray(18 ** 3 * 4);
  let i = 0;
  for (let r = 0; r < 256; r += 15)
    for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) d.set([r, g, b, 255], i++ * 4);
  return d;
};
const gray = Array.from({ length: 256 }, (_, i) => [i, i, i] as RGB);
const hue = ([r, g, b]: RGB): number => {
  const max = Math.max(r, g, b);
  const c = max - Math.min(r, g, b);
  const h = max === r ? (g - b) / c : max === g ? 2 + (b - r) / c : 4 + (r - g) / c;
  return (h * 60 + 360) % 360;
};
const chroma = (p: RGB): number => Math.max(...p) - Math.min(...p);

describe('valores neutros', () => {
  it.each(['curves', 'levels', 'hsl', 'basic', 'lut'] as const)('%s no cambia ningún píxel', (kind) => {
    const d = sample();
    applyAdjustment(d, defaultAdjustment(kind));
    expect(d).toEqual(sample());
  });
  it('una tabla de identidad de cualquier tamaño tampoco, ni con intensidad 0', () => {
    for (const n of [2, 17, 33]) {
      const d = sample();
      applyAdjustment(d, identityLut(n));
      expect(d).toEqual(sample());
    }
    const d = sample();
    applyAdjustment(d, { ...presetLut('Sepia')!, amount: 0 });
    expect(d).toEqual(sample());
  });
});

describe('curvas', () => {
  it('pasa por los puntos y no se pasa de largo', () => {
    const f = curveFn([
      [0, 0],
      [60, 20],
      [70, 200],
      [255, 255],
    ]);
    expect(f(60)).toBeCloseTo(20);
    expect(f(70)).toBeCloseTo(200);
    for (let x = 1; x < 256; x++) expect(f(x)).toBeGreaterThanOrEqual(f(x - 1) - 1e-6);
  });
  it('queda plana fuera de los extremos', () => {
    const f = curveFn([
      [50, 10],
      [200, 240],
    ]);
    expect([f(0), f(255)]).toEqual([10, 240]);
  });
  it('aplica primero el canal y después el maestro', () => {
    const adj = curves({
      r: [
        [0, 100],
        [255, 100],
      ],
      rgb: [
        [0, 255],
        [255, 0],
      ],
    });
    expect(run(adj, [10, 0, 255])).toEqual([[155, 255, 0]]);
  });
});

describe('niveles', () => {
  it('estira la entrada, limita la salida y aplica gamma', () => {
    const f = levelsFn({ black: 50, gamma: 1, white: 150, outBlack: 20, outWhite: 220 });
    expect([f(0), f(50), f(100), f(150), f(255)]).toEqual([20, 20, 120, 220, 220]);
    expect(levelsFn({ ...FLAT_LEVELS, gamma: 2 })(64)).toBeGreaterThan(120);
  });
  it('automático: usa el rango ocupado', () => {
    const d = new Uint8ClampedArray(101 * 4);
    for (let i = 0; i <= 100; i++) d.set([60 + i, 60 + i, 60 + i, 255], i * 4);
    const h = histogram(d);
    expect(percentile(h.y, 0.5)).toBe(110);
    const l = autoLevels(h.rgb);
    expect([l.black, l.white]).toEqual([60, 160]);
    const [a, b] = run(levels({ rgb: l }), [60, 60, 60], [160, 160, 160]);
    expect([a![0], b![0]]).toEqual([0, 255]);
  });
  it('automático sin nada para estirar no hace nada', () => {
    expect(autoLevels(histogram(new Uint8ClampedArray(16)).rgb)).toEqual(FLAT_LEVELS);
    expect(autoBasic(histogram(new Uint8ClampedArray(16).fill(90)))).toEqual(basic());
  });
});

describe('tono y saturación', () => {
  it('las familias de color se reparten sin huecos', () => {
    for (let h = 0; h < 360; h++) {
      const s = [0, 60, 120, 180, 240, 300].reduce((a, c) => a + rangeWeight(h, c), 0);
      expect(s).toBeCloseTo(1);
    }
  });
  it('gira el tono de todo', () => {
    expect(run(hsl({ all: { h: 120 } }), [255, 0, 0], [80, 80, 80])).toEqual([
      [0, 255, 0],
      [80, 80, 80],
    ]);
  });
  it('un rango no toca los otros colores ni los grises', () => {
    const [red, green, g] = run(
      hsl({ reds: { s: -100, l: 50 } }),
      [200, 30, 30],
      [30, 200, 30],
      [90, 90, 90],
    );
    expect(chroma(red!)).toBe(0);
    expect(green).toEqual([30, 200, 30]);
    expect(g).toEqual([90, 90, 90]);
  });
  it('saturar no cambia el tono ni corta canales', () => {
    const [a] = run(hsl({ all: { s: 100 } }), [150, 120, 100]);
    expect(chroma(a!)).toBeGreaterThan(100);
    expect(Math.abs(hue(a!) - hue([150, 120, 100]))).toBeLessThan(2);
  });
  it('saturación -100 deja gris', () => {
    for (const p of run(hsl({ all: { s: -100 } }), [200, 30, 90], [3, 250, 40])) expect(chroma(p)).toBe(0);
  });
});

describe('luz y color', () => {
  const keys = ['exposure', 'brightness', 'contrast', 'highlights', 'shadows'] as const;
  const cases = keys.flatMap((k) => [-100, -50, 50, 100].map((v) => [k, v] as const));
  it.each(cases)('%s %i: los grises siguen grises y en orden', (k, v) => {
    const out = run(basic({ [k]: v } as Partial<BasicAdj>), ...gray);
    for (let i = 0; i < 256; i++) {
      expect(chroma(out[i]!)).toBeLessThanOrEqual(1);
      if (i) expect(out[i]![0]).toBeGreaterThanOrEqual(out[i - 1]![0]);
    }
  });
  it('sombras y luces actúan en su zona', () => {
    const [lo, hi] = run(basic({ shadows: 100 }), [40, 40, 40], [230, 230, 230]);
    expect(lo![0]).toBeGreaterThan(60);
    expect(hi![0]).toBeLessThan(233);
    const [lo2, hi2] = run(basic({ highlights: -100 }), [40, 40, 40], [230, 230, 230]);
    expect(lo2![0]).toBeGreaterThan(38);
    expect(hi2![0]).toBeLessThan(205);
  });
  it('la temperatura calienta o enfría sin cambiar mucho la luz', () => {
    const [w, c] = [60, -60].map((temperature) => run(basic({ temperature }), [128, 128, 128])[0]!);
    expect(w![0]).toBeGreaterThan(w![2] + 20);
    expect(c![2]).toBeGreaterThan(c![0] + 20);
    for (const p of [w!, c!])
      expect(Math.abs(0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] - 128)).toBeLessThan(6);
  });
  it('la intensidad cuida la piel y lo que ya es intenso', () => {
    const gain = (p: RGB) => chroma(run(basic({ vibrance: 80 }), p)[0]!) / chroma(p);
    const dull = gain([110, 125, 150]);
    expect(dull).toBeGreaterThan(1.3);
    expect(gain([220, 175, 145])).toBeLessThan(dull - 0.15);
    expect(gain([20, 60, 240])).toBeLessThan(1.2);
  });
  it('saturar al máximo conserva el tono', () => {
    const p: RGB = [230, 150, 60];
    const [o] = run(basic({ saturation: 100, exposure: 40 }), p);
    expect(Math.abs(hue(o!) - hue(p))).toBeLessThan(12);
  });
});

describe('blanco y negro', () => {
  it('usa el peso de cada color', () => {
    const out = run(bw(), [255, 0, 0], [255, 255, 0], [0, 0, 255], [255, 0, 255], [77, 77, 77]);
    expect(out.map((p) => p[0])).toEqual([102, 153, 51, 204, 77]);
    for (const p of out) expect(chroma(p)).toBe(0);
  });
});

describe('estilos', () => {
  it('hay doce, distintos entre sí, y todos cambian la foto', () => {
    expect(PRESETS).toHaveLength(12);
    const seen = new Set(
      PRESETS.map((n) => String(run(presetLut(n)!, [180, 130, 100], [60, 90, 130], [90, 140, 70]))),
    );
    expect(seen.size).toBe(12);
    expect(presetLut('no existe')).toBeNull();
  });
});

describe('.cube', () => {
  const cube = (size: number, f: (r: number, g: number, b: number) => RGB, head = '') => {
    const rows: string[] = [];
    const k = 1 / (size - 1);
    for (let b = 0; b < size; b++)
      for (let g = 0; g < size; g++)
        for (let r = 0; r < size; r++) rows.push(f(r * k, g * k, b * k).join(' '));
    return `# hola\r\nTITLE "Mi tabla"\r\nLUT_3D_SIZE ${size}\r\n${head}\r\n${rows.join('\r\n')}\r\n`;
  };
  it('lee una tabla 3D y la aplica', () => {
    const l = parseCube(cube(5, (r, g, b) => [b, g, r]));
    expect([l.name, l.size]).toEqual(['Mi tabla', 5]);
    expect(run(l, [10, 90, 250])).toEqual([[250, 90, 10]]);
    expect(run({ ...l, amount: 50 }, [10, 90, 250])).toEqual([[130, 90, 130]]);
  });
  it('reduce las muy grandes y respeta el dominio', () => {
    expect(parseCube(cube(40, (r, g, b) => [r, g, b])).size).toBe(33);
    const l = parseCube(cube(3, (r, g, b) => [r, g, b], 'DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2'));
    expect(run(l, [200, 100, 0])).toEqual([[100, 50, 0]]);
  });
  it('lee tablas 1D', () => {
    const l = parseCube('LUT_1D_SIZE 2\n1 0 0\n0 1 1', 'archivo');
    expect(l.name).toBe('archivo');
    expect(run(l, [255, 40, 40])).toEqual([[0, 40, 40]]);
  });
  it.each([
    ['cualquier cosa', /no dice su tamaño/],
    ['0 0 0', /no dice su tamaño/],
    ['LUT_3D_SIZE 1', /tamaño/],
    ['LUT_3D_SIZE 2\n0 0 0', /incompleto/],
    ['LUT_3D_SIZE 2\n0 0 x', /dañado/],
    ['LUT_1D_SIZE 2\nDOMAIN_MAX 0 0 0\n0 0 0\n1 1 1', /dañado/],
  ])('explica qué está mal: %s', (text, msg) => {
    expect(() => parseCube(text)).toThrow(msg);
  });
});

describe('filtros', () => {
  const W = 64;
  const H = 48;
  const image = (f: (x: number, y: number) => readonly number[]) => {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set(f(x, y), (y * W + x) * 4);
    return d;
  };
  const flat = image(() => [120, 60, 200, 255]);
  const edge = image((x) => (x < 32 ? [40, 40, 40, 255] : [200, 200, 200, 255]));
  const at = (d: Uint8ClampedArray, x: number, y: number, c = 0) => d[(y * W + x) * 4 + c]!;
  const std = (d: Uint8ClampedArray, x0: number, x1: number) => {
    const v: number[] = [];
    for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) v.push(at(d, x, y));
    const m = v.reduce((a, b) => a + b) / v.length;
    return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
  };

  it.each<FilterParams>([
    { kind: 'blur', radius: 1.5 },
    { kind: 'blur', radius: 9 },
    { kind: 'sharpen', amount: 150, radius: 2, threshold: 0 },
    { kind: 'denoise', strength: 60, color: 60 },
    { kind: 'pixelate', size: 7 },
  ])('$kind deja igual un color liso', (p) => {
    const out = runFilter(flat, W, H, p);
    for (let i = 0; i < out.length; i++) expect(Math.abs(out[i]! - flat[i]!)).toBeLessThanOrEqual(1);
  });
  it('en cero no cambia nada', () => {
    expect(runFilter(edge, W, H, { kind: 'grain', amount: 0, size: 1, color: false })).toEqual(edge);
  });
  it('desenfocar suaviza el borde y no oscurece junto a lo transparente', () => {
    const o = runFilter(edge, W, H, { kind: 'blur', radius: 4 });
    expect(at(o, 31, 20)).toBeGreaterThan(100);
    expect(at(o, 2, 20)).toBe(40);
    const half = image((x) => (x < 32 ? [200, 100, 50, 255] : [0, 0, 0, 0]));
    const b = runFilter(half, W, H, { kind: 'blur', radius: 4 });
    expect(Math.abs(at(b, 33, 20) - 200)).toBeLessThanOrEqual(3);
    expect(at(b, 32, 20, 3)).toBeGreaterThan(80);
    expect(at(b, 32, 20, 3)).toBeLessThan(150);
  });
  it('enfocar aumenta el contraste del borde', () => {
    const o = runFilter(edge, W, H, { kind: 'sharpen', amount: 100, radius: 1.5, threshold: 0 });
    expect(at(o, 31, 20)).toBeLessThan(30);
    expect(at(o, 32, 20)).toBeGreaterThan(210);
  });
  it('reducir ruido limpia y conserva el borde', () => {
    const noisy = runFilter(edge, W, H, { kind: 'grain', amount: 30, size: 1, color: true });
    const o = runFilter(noisy, W, H, { kind: 'denoise', strength: 60, color: 80 });
    expect(std(noisy, 0, 28)).toBeGreaterThan(4);
    expect(std(o, 0, 28)).toBeLessThan(std(noisy, 0, 28) / 2);
    expect(at(o, 33, 20) - at(o, 30, 20)).toBeGreaterThan(130);
  });
  it.each<FilterParams>([
    { kind: 'blur', radius: 2 },
    { kind: 'sharpen', amount: 90, radius: 2, threshold: 3 },
    { kind: 'grain', amount: 50, size: 2.5, color: true },
    { kind: 'pixelate', size: 10 },
    { kind: 'denoise', strength: 40, color: 50 },
  ])('$kind por pedazos da lo mismo que entero', (p) => {
    const src = image((x, y) => [(x * 13 + y * 7) % 256, (x * y) % 256, (y * 31) % 256, 255]);
    const whole = runFilter(src, W, H, p);
    const y0 = Math.max(0, 20 - filterMargin(p));
    const part = runFilter(src.slice(y0 * W * 4), W, H - y0, p, { x: 0, y: y0, scale: 1 });
    for (let y = 20; y < H; y++)
      for (let x = 0; x < W; x++)
        expect(Math.abs(at(whole, x, y) - at(part, x, y - y0))).toBeLessThanOrEqual(1);
  });
  it('pixelar arma bloques parejos', () => {
    const o = runFilter(edge, W, H, { kind: 'pixelate', size: 20 });
    expect(new Set(Array.from({ length: 20 }, (_, i) => at(o, 20 + i, 5))).size).toBe(1);
  });
});
