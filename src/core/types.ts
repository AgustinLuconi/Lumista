// Modelo del documento. Es inmutable: cada cambio crea objetos nuevos (así deshacer es guardar referencias).
// Los píxeles viven en Bitmap (mutable, ver bitmap.ts) y se modifican solo a través de PixelEdit.
import type { Bitmap } from './bitmap';
import type { Adjustment } from './adjust/types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Matriz afín [a b c d e f], igual que CanvasRenderingContext2D.setTransform. */
export type Matrix = readonly [number, number, number, number, number, number];

/** Modos de fusión: son los del canvas del navegador, con el mismo resultado que en Photoshop para RGB. */
export type BlendMode =
  | 'source-over'
  | 'darken'
  | 'multiply'
  | 'color-burn'
  | 'lighten'
  | 'screen'
  | 'color-dodge'
  | 'lighter'
  | 'overlay'
  | 'soft-light'
  | 'hard-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

/** Máscara: el alfa del bitmap es lo que se ve (255 = se ve). Fuera del bitmap vale `outside`. */
export interface LayerMask {
  bmp: Bitmap;
  x: number;
  y: number;
  outside: 0 | 1;
  enabled: boolean;
}

interface LayerBase {
  id: string;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
  blend: BlendMode;
  locked: boolean;
  /** Recortada a la capa de abajo (máscara de recorte). */
  clip: boolean;
  mask: LayerMask | null;
}

export interface RasterLayer extends LayerBase {
  type: 'raster';
  bmp: Bitmap;
  x: number;
  y: number;
}

export interface TextProps {
  text: string;
  font: string;
  size: number;
  weight: number;
  italic: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  /** Múltiplo del tamaño. */
  lineHeight: number;
  /** En milésimas del tamaño. */
  spacing: number;
  /** Contorno por fuera de la letra. Ancho en % del tamaño. */
  outline?: { color: string; width: number };
  /** Sombra. Fuerza 0..100. */
  shadow?: { color: string; strength: number };
}

export interface TextLayer extends LayerBase {
  type: 'text';
  text: TextProps;
  /** Centro del texto en el documento. */
  cx: number;
  cy: number;
  /** Radianes. */
  angle: number;
}

/** Capa de ajuste: cambia los colores de todo lo que tiene debajo, sin tocar los píxeles. */
export interface AdjustLayer extends LayerBase {
  type: 'adjust';
  adj: Adjustment;
}

export interface GroupLayer extends LayerBase {
  type: 'group';
  /** De abajo hacia arriba. */
  children: readonly Layer[];
  open: boolean;
}

export type Layer = RasterLayer | TextLayer | AdjustLayer | GroupLayer;

export interface Doc {
  id: string;
  name: string;
  width: number;
  height: number;
  /** De abajo hacia arriba. */
  layers: readonly Layer[];
}
