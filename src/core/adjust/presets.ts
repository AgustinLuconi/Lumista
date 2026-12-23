// Estilos de un toque. Cada uno es una receta de ajustes que se condensa en una tabla de color chica:
// así queda como una sola capa, con su intensidad.
import { applyAdjustment } from './apply';
import { basic, bw, curves, hsl } from './defaults';
import type { Adjustment, LutAdj } from './types';

interface Recipe {
  name: string;
  steps: readonly Adjustment[];
}

const RECIPES: readonly Recipe[] = [
  {
    name: 'Nítido',
    steps: [basic({ contrast: 22, vibrance: 35, shadows: 12, highlights: -15 })],
  },
  {
    name: 'Siesta',
    steps: [
      basic({ temperature: 38, brightness: 8, highlights: -20, vibrance: 15 }),
      curves({
        rgb: [
          [0, 14],
          [70, 72],
          [255, 250],
        ],
        b: [
          [0, 18],
          [255, 232],
        ],
      }),
    ],
  },
  {
    name: 'Patagonia',
    steps: [
      basic({ temperature: -32, contrast: 18, saturation: -12 }),
      curves({
        b: [
          [0, 16],
          [128, 134],
          [255, 255],
        ],
      }),
    ],
  },
  {
    name: 'Película',
    steps: [
      curves({
        rgb: [
          [0, 28],
          [60, 66],
          [180, 192],
          [255, 243],
        ],
        r: [
          [0, 0],
          [128, 134],
          [255, 255],
        ],
        g: [
          [0, 5],
          [128, 128],
          [255, 252],
        ],
        b: [
          [0, 14],
          [128, 122],
          [255, 238],
        ],
      }),
      basic({ saturation: -12 }),
    ],
  },
  {
    name: 'Butaca',
    steps: [
      basic({ contrast: 20, highlights: -10 }),
      curves({
        r: [
          [0, 0],
          [70, 56],
          [190, 204],
          [255, 255],
        ],
        g: [
          [0, 4],
          [128, 128],
          [255, 248],
        ],
        b: [
          [0, 26],
          [80, 92],
          [190, 172],
          [255, 226],
        ],
      }),
    ],
  },
  {
    name: 'Algodón',
    steps: [
      basic({ brightness: 28, contrast: -22, saturation: -14, shadows: 25 }),
      curves({
        r: [
          [0, 12],
          [255, 255],
        ],
        b: [
          [0, 16],
          [255, 252],
        ],
      }),
    ],
  },
  {
    name: 'Yerba',
    steps: [
      hsl({ yellows: { h: 14, s: -10 }, greens: { h: 12, s: -22, l: -8 }, blues: { s: -30 } }),
      basic({ temperature: 10, contrast: 12, tint: -8 }),
    ],
  },
  {
    name: 'Ocaso',
    steps: [
      basic({ temperature: 22, tint: 30, contrast: 10, vibrance: 25 }),
      curves({
        r: [
          [0, 10],
          [128, 144],
          [255, 255],
        ],
        b: [
          [0, 34],
          [128, 124],
          [255, 236],
        ],
      }),
    ],
  },
  {
    name: 'Neón',
    steps: [
      hsl({ blues: { h: 14, s: 30 }, cyans: { s: 25 }, magentas: { s: 30 }, reds: { h: -12, s: 15 } }),
      basic({ contrast: 28, tint: 18, temperature: -14, vibrance: 40 }),
    ],
  },
  {
    name: 'Tiza',
    steps: [
      basic({ saturation: -62, contrast: 30, shadows: 10 }),
      curves({
        rgb: [
          [0, 8],
          [255, 250],
        ],
      }),
    ],
  },
  {
    name: 'Milonga',
    steps: [bw({ reds: 55, yellows: 70 }), basic({ contrast: 42 })],
  },
  {
    name: 'Sepia',
    steps: [
      bw(),
      curves({
        r: [
          [0, 26],
          [128, 150],
          [255, 252],
        ],
        g: [
          [0, 16],
          [128, 126],
          [255, 238],
        ],
        b: [
          [0, 8],
          [128, 96],
          [255, 208],
        ],
      }),
    ],
  },
];

export const PRESETS: readonly string[] = RECIPES.map((r) => r.name);

const SIZE = 17;
const cache = new Map<string, LutAdj>();

/** Tabla del estilo (null si no existe). */
export function presetLut(name: string): LutAdj | null {
  const have = cache.get(name);
  if (have) return have;
  const recipe = RECIPES.find((r) => r.name === name);
  if (!recipe) return null;
  const px = new Uint8ClampedArray(SIZE ** 3 * 4);
  let i = 0;
  const v = (n: number) => (n * 255) / (SIZE - 1);
  for (let b = 0; b < SIZE; b++)
    for (let g = 0; g < SIZE; g++)
      for (let r = 0; r < SIZE; r++) {
        px[i++] = v(r);
        px[i++] = v(g);
        px[i++] = v(b);
        px[i++] = 255;
      }
  for (const s of recipe.steps) applyAdjustment(px, s);
  const data = new Float32Array(SIZE ** 3 * 3);
  for (let k = 0, o = 0; k < px.length; k += 4) for (let c = 0; c < 3; c++) data[o++] = px[k + c]! / 255;
  const lut: LutAdj = { kind: 'lut', name, size: SIZE, data, amount: 100 };
  cache.set(name, lut);
  return lut;
}
