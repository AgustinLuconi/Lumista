// Ajustes no destructivos. Todos trabajan píxel por píxel (sin mirar vecinos), así se pueden calcular por zonas.

/** Punto de una curva, 0..255. */
export type CurvePoint = readonly [number, number];
export type CurveChannel = 'rgb' | 'r' | 'g' | 'b';

export interface CurvesAdj {
  kind: 'curves';
  rgb: readonly CurvePoint[];
  r: readonly CurvePoint[];
  g: readonly CurvePoint[];
  b: readonly CurvePoint[];
}

export interface LevelsChannel {
  /** Entrada: negro y blanco 0..255, gamma 0.1..9.99 (1 = sin cambio). Salida: 0..255. */
  black: number;
  gamma: number;
  white: number;
  outBlack: number;
  outWhite: number;
}
export interface LevelsAdj {
  kind: 'levels';
  rgb: LevelsChannel;
  r: LevelsChannel;
  g: LevelsChannel;
  b: LevelsChannel;
}

export type HueRange = 'all' | 'reds' | 'yellows' | 'greens' | 'cyans' | 'blues' | 'magentas';
export interface HslShift {
  /** -180..180 */
  h: number;
  /** -100..100 */
  s: number;
  /** -100..100 */
  l: number;
}
export interface HslAdj {
  kind: 'hsl';
  ranges: Readonly<Record<HueRange, HslShift>>;
}

/** Luz y color, los controles de todos los días. Todos -100..100, 0 = sin cambio. */
export interface BasicAdj {
  kind: 'basic';
  exposure: number;
  brightness: number;
  contrast: number;
  highlights: number;
  shadows: number;
  temperature: number;
  tint: number;
  vibrance: number;
  saturation: number;
}

/** Tabla de color 3D (.cube). data: r,g,b 0..1, r es el índice que más rápido cambia. */
export interface LutAdj {
  kind: 'lut';
  name: string;
  size: number;
  data: Float32Array;
  /** 0..100 */
  amount: number;
}

export interface BwAdj {
  kind: 'bw';
  /** Peso de cada color, -100..200 (Photoshop: rojos 40, amarillos 60, verdes 40, cianes 60, azules 20, magentas 80). */
  reds: number;
  yellows: number;
  greens: number;
  cyans: number;
  blues: number;
  magentas: number;
}

export interface InvertAdj {
  kind: 'invert';
}

export type Adjustment = CurvesAdj | LevelsAdj | HslAdj | BasicAdj | LutAdj | BwAdj | InvertAdj;
export type AdjustKind = Adjustment['kind'];
