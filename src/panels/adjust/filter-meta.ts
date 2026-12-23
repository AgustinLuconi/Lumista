import type { FilterKind, FilterParams } from '@/core/adjust/filters';
import type { IconName } from '@/ui/icons';
import { dec1 } from './meta';

export interface FilterControl {
  key: string;
  label: string;
  min: number;
  max: number;
  step?: number;
  curve?: number;
  format?: (v: number) => string;
}

export interface FilterMeta {
  name: string;
  /** Texto de la espera. */
  action: string;
  icon: IconName;
  initial: FilterParams;
  controls: readonly FilterControl[];
}

const px = (v: number) => `${dec1(v)} px`;
const whole = (v: number) => `${v} px`;
const pct = (v: number) => `${v} %`;

export const FILTERS: Readonly<Record<FilterKind, FilterMeta>> = {
  blur: {
    name: 'Desenfocar',
    action: 'Desenfocando',
    icon: 'feather',
    initial: { kind: 'blur', radius: 6 },
    controls: [{ key: 'radius', label: 'Radio', min: 0, max: 150, step: 0.5, curve: 2.2, format: px }],
  },
  sharpen: {
    name: 'Enfocar',
    action: 'Enfocando',
    icon: 'sharpen',
    initial: { kind: 'sharpen', amount: 80, radius: 1.2, threshold: 2 },
    controls: [
      { key: 'amount', label: 'Cantidad', min: 0, max: 300, format: pct },
      { key: 'radius', label: 'Radio', min: 0.3, max: 10, step: 0.1, curve: 1.8, format: px },
      { key: 'threshold', label: 'Proteger zonas lisas', min: 0, max: 20 },
    ],
  },
  denoise: {
    name: 'Reducir ruido',
    action: 'Reduciendo el ruido',
    icon: 'denoise',
    initial: { kind: 'denoise', strength: 35, color: 50 },
    controls: [
      { key: 'strength', label: 'Ruido de luz', min: 0, max: 100 },
      { key: 'color', label: 'Ruido de color', min: 0, max: 100 },
    ],
  },
  grain: {
    name: 'Grano',
    action: 'Agregando grano',
    icon: 'grain',
    initial: { kind: 'grain', amount: 25, size: 1, color: false },
    controls: [
      { key: 'amount', label: 'Cantidad', min: 0, max: 100 },
      { key: 'size', label: 'Tamaño', min: 1, max: 8, step: 0.1, curve: 1.5, format: px },
    ],
  },
  pixelate: {
    name: 'Pixelar',
    action: 'Pixelando',
    icon: 'pixelate',
    initial: { kind: 'pixelate', size: 14 },
    controls: [{ key: 'size', label: 'Tamaño del bloque', min: 2, max: 200, curve: 2, format: whole }],
  },
};
export const FILTER_KINDS = Object.keys(FILTERS) as FilterKind[];
