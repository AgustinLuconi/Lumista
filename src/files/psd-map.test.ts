import { describe, expect, it } from 'vitest';
import type { AdjustmentLayer } from 'ag-psd';
import type { Adjustment, BasicAdj, HslShift } from '@/core/adjust/types';
import type { BlendMode, TextProps } from '@/core/types';
import {
  adjustFromPsd,
  adjustToPsd,
  basicToPsd,
  blendFromPsd,
  blendToPsd,
  colorToHex,
  cubeToLut,
  fitCurve,
  fontFromPsd,
  fontToPsd,
  lutToCube,
  PsdNotes,
  textFromPsd,
  textToPsd,
} from './psd-map';

const none = () => () => {};
const FONTS = ['Outfit', 'Inter', 'Montserrat', 'Playfair Display', 'Roboto Slab', 'Bebas Neue', 'Oswald'];
const basic: BasicAdj = {
  kind: 'basic',
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  tint: 0,
  vibrance: 0,
  saturation: 0,
};
const text: TextProps = {
  text: 'Hola\nmundo',
  font: 'Montserrat',
  size: 40,
  weight: 700,
  italic: true,
  color: '#ff8800',
  align: 'center',
  lineHeight: 1.25,
  spacing: 50,
};

describe('modos de fusión', () => {
  it('los de la app van y vuelven iguales', () => {
    const all: BlendMode[] = ['source-over', 'multiply', 'lighter', 'color-burn', 'soft-light', 'luminosity'];
    for (const b of all) expect(blendFromPsd(blendToPsd(b))).toEqual({ blend: b, exact: true });
  });
  it('los que no existen usan el más parecido y lo avisan', () => {
    expect(blendFromPsd('linear burn')).toEqual({ blend: 'color-burn', exact: false });
    expect(blendFromPsd('vivid light')).toEqual({ blend: 'hard-light', exact: false });
    expect(blendFromPsd('pass through')).toEqual({ blend: 'source-over', exact: true });
  });
});

describe('ajustes', () => {
  const round = (a: Adjustment) => adjustToPsd(a, none).map(adjustFromPsd);
  const ch = { black: 10, gamma: 1.2, white: 240, outBlack: 5, outWhite: 250 };
  const z: HslShift = { h: 0, s: 0, l: 0 };
  it('van y vuelven sin cambios', () => {
    const id = [
      [0, 0],
      [255, 255],
    ] as const;
    const list: Adjustment[] = [
      { kind: 'invert' },
      { kind: 'levels', rgb: ch, r: ch, g: ch, b: ch },
      {
        kind: 'curves',
        rgb: [
          [0, 10],
          [120, 160],
          [255, 250],
        ],
        r: id,
        g: id,
        b: id,
      },
      {
        kind: 'hsl',
        ranges: {
          all: { h: 20, s: -30, l: 5 },
          reds: z,
          yellows: z,
          greens: { h: 0, s: 40, l: 0 },
          cyans: z,
          blues: z,
          magentas: z,
        },
      },
      { kind: 'bw', reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 },
    ];
    for (const a of list) expect(round(a)).toEqual([a]);
  });
  it('luz y color se escribe como curvas e intensidad', () => {
    const lighter = () => (d: Uint8ClampedArray) => {
      for (let i = 0; i < d.length; i++) if (i % 4 < 3) d[i] = d[i]! + 30;
    };
    const out = basicToPsd({ ...basic, brightness: 20, saturation: 30 }, lighter);
    expect(out.map((o) => o.type)).toEqual(['curves', 'vibrance']);
    const r = (out[0] as Extract<AdjustmentLayer, { type: 'curves' }>).channels![1]!;
    expect(r[0]).toEqual({ input: 0, output: 30 });
    expect(r.length).toBeLessThanOrEqual(19);
    expect(basicToPsd({ ...basic, saturation: 30 }, none).map((o) => o.type)).toEqual(['vibrance']);
  });
  it('una curva ajustada sigue a la tabla original', () => {
    const v = Array.from({ length: 256 }, (_, i) => 255 * (i / 255) ** 0.5);
    const p = fitCurve(v);
    for (let k = 1; k < p.length; k++)
      for (let x = p[k - 1]![0]; x <= p[k]![0]; x++) {
        const [a, b] = [p[k - 1]!, p[k]!];
        const y = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
        if (x > 8) expect(Math.abs(y - v[x]!)).toBeLessThan(4);
      }
  });
  it('la exposición 0 no cambia nada y los que faltan dan null', () => {
    const c = adjustFromPsd({ type: 'exposure', exposure: 0, offset: 0, gamma: 1 });
    expect(c).toMatchObject({
      kind: 'curves',
      rgb: [
        [0, 0],
        [255, 255],
      ],
    });
    expect(adjustFromPsd({ type: 'posterize', levels: 4 })).toBeNull();
    expect(adjustFromPsd({ type: 'hue/saturation', colorize: true })).toBeNull();
  });
  it('las tablas de color se leen y escriben como .cube', () => {
    const data = Float32Array.from({ length: 24 }, (_, i) => (i % 5) / 4);
    const l = cubeToLut(lutToCube({ kind: 'lut', name: 'Cine', size: 2, data, amount: 100 }), 'Cine');
    expect(l?.size).toBe(2);
    expect([...l!.data]).toEqual([...data]);
    expect(cubeToLut('LUT_3D_SIZE 2\n0 0 0', 'x')).toBeNull();
    expect(cubeToLut('hola', 'x')).toBeNull();
  });
});

describe('texto', () => {
  it('va y vuelve con posición, giro y estilo', () => {
    const r = textFromPsd(textToPsd(text, 100, 80, 0.3), FONTS)!;
    expect(r.props).toEqual(text);
    expect(r).toMatchObject({ x: 100, y: 80, fontOk: true, box: null });
    expect(r.angle).toBeCloseTo(0.3);
  });
  it('la escala de Photoshop se suma al tamaño', () => {
    const t = { ...textToPsd(text, 0, 0, 0), transform: [2, 0, 0, 2, 5, 6] };
    expect(textFromPsd(t, FONTS)!.props.size).toBe(80);
  });
  it('lo que no se puede representar queda como imagen', () => {
    const t = textToPsd(text, 0, 0, 0);
    expect(textFromPsd({ ...t, orientation: 'vertical' }, FONTS)).toBeNull();
    expect(textFromPsd({ ...t, warp: { style: 'arc' } }, FONTS)).toBeNull();
    expect(textFromPsd({ ...t, transform: [1, 0, 0.5, 1, 0, 0] }, FONTS)).toBeNull();
    const mixed = [
      { length: 5, style: { fontSize: 10 } },
      { length: 5, style: { fontSize: 20 } },
    ];
    expect(textFromPsd({ ...t, styleRuns: mixed }, FONTS)).toBeNull();
    // Un cambio de estilo solo en espacios no molesta.
    const spaces = [
      { length: 4, style: { fontSize: 10 } },
      { length: 1, style: { fontSize: 20 } },
      { length: 5, style: { fontSize: 10 } },
    ];
    expect(textFromPsd({ ...t, styleRuns: spaces }, FONTS)!.props.size).toBe(10);
  });
  it('reconoce las fuentes por su nombre técnico', () => {
    expect(fontToPsd(text)).toBe('Montserrat-BoldItalic');
    expect(fontFromPsd('Montserrat-BoldItalic', FONTS)).toEqual({
      font: 'Montserrat',
      weight: 700,
      italic: true,
      exact: true,
    });
    expect(fontFromPsd('BebasNeue-Regular', FONTS)).toMatchObject({
      font: 'Bebas Neue',
      weight: 400,
      exact: true,
    });
    expect(fontFromPsd('TimesNewRomanPS-BoldMT', FONTS)).toMatchObject({
      font: 'Playfair Display',
      weight: 700,
      exact: false,
    });
    expect(fontFromPsd('MyriadPro-Semibold', FONTS)).toMatchObject({
      font: 'Inter',
      weight: 600,
      exact: false,
    });
  });
});

it('colores en cualquier modo', () => {
  expect(colorToHex({ r: 255, g: 136, b: 0 })).toBe('#ff8800');
  expect(colorToHex({ fr: 1, fg: 0, fb: 0.5 })).toBe('#ff0080');
  expect(colorToHex({ c: 0, m: 0, y: 0, k: 255 })).toBe('#000000');
  expect(colorToHex({ k: 128 })).toBe('#808080');
});

it('los avisos se cuentan en singular y plural', () => {
  const n = new PsdNotes();
  expect(n.list()).toEqual([]);
  n.effects = 2;
  n.adjust({ type: 'posterize' });
  n.fonts.add('Futura');
  expect(n.list()).toEqual([
    '2 capas tienen efectos (sombra, trazo, brillo…) que todavía no se pueden mostrar.',
    'Un ajuste se omitió porque acá no existe: posterizar.',
    'Falta la fuente Futura: se usó una parecida.',
  ]);
});
