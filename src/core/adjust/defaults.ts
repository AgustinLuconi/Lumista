// Valores iniciales de cada ajuste. Todos neutros, salvo blanco y negro e invertir, que no tienen punto neutro.
import type {
  Adjustment,
  AdjustKind,
  BasicAdj,
  BwAdj,
  CurvesAdj,
  HslAdj,
  HslShift,
  HueRange,
  LevelsAdj,
  LevelsChannel,
  LutAdj,
} from './types';

export const LINE = [
  [0, 0],
  [255, 255],
] as const;

export const curves = (p: Partial<Omit<CurvesAdj, 'kind'>> = {}): CurvesAdj => ({
  kind: 'curves',
  rgb: LINE,
  r: LINE,
  g: LINE,
  b: LINE,
  ...p,
});

export const FLAT_LEVELS: LevelsChannel = { black: 0, gamma: 1, white: 255, outBlack: 0, outWhite: 255 };
export const levels = (p: Partial<Omit<LevelsAdj, 'kind'>> = {}): LevelsAdj => ({
  kind: 'levels',
  rgb: FLAT_LEVELS,
  r: FLAT_LEVELS,
  g: FLAT_LEVELS,
  b: FLAT_LEVELS,
  ...p,
});

export const NO_SHIFT: HslShift = { h: 0, s: 0, l: 0 };
export const HUE_RANGES = ['all', 'reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas'] as const;
export const hsl = (p: Partial<Record<HueRange, Partial<HslShift>>> = {}): HslAdj => ({
  kind: 'hsl',
  ranges: Object.fromEntries(HUE_RANGES.map((k) => [k, { ...NO_SHIFT, ...p[k] }])) as Record<
    HueRange,
    HslShift
  >,
});

export const basic = (p: Partial<Omit<BasicAdj, 'kind'>> = {}): BasicAdj => ({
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
  ...p,
});

export const bw = (p: Partial<Omit<BwAdj, 'kind'>> = {}): BwAdj => ({
  kind: 'bw',
  reds: 40,
  yellows: 60,
  greens: 40,
  cyans: 60,
  blues: 20,
  magentas: 80,
  ...p,
});

/** Tabla de identidad: cada color va a sí mismo. */
export function identityLut(size = 2, name = 'LUT'): LutAdj {
  const data = new Float32Array(size ** 3 * 3);
  const k = 1 / (size - 1);
  let i = 0;
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        data[i++] = r * k;
        data[i++] = g * k;
        data[i++] = b * k;
      }
  return { kind: 'lut', name, size, data, amount: 100 };
}

export function defaultAdjustment(kind: AdjustKind): Adjustment {
  switch (kind) {
    case 'curves':
      return curves();
    case 'levels':
      return levels();
    case 'hsl':
      return hsl();
    case 'basic':
      return basic();
    case 'bw':
      return bw();
    case 'lut':
      return identityLut();
    case 'invert':
      return { kind: 'invert' };
  }
}
