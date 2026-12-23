import type { AdjustKind } from '@/core/adjust/types';
import type { IconName } from '@/ui/icons';

/** Ajustes que se agregan desde la galería, en orden. */
export const ADJUSTMENTS: readonly { kind: Exclude<AdjustKind, 'lut'>; name: string; icon: IconName }[] = [
  { kind: 'basic', name: 'Luz y color', icon: 'sun' },
  { kind: 'curves', name: 'Curvas', icon: 'curves' },
  { kind: 'levels', name: 'Niveles', icon: 'levels' },
  { kind: 'hsl', name: 'Tono y saturación', icon: 'drop' },
  { kind: 'bw', name: 'Blanco y negro', icon: 'bw' },
  { kind: 'invert', name: 'Invertir', icon: 'invert' },
];

const nf = (digits: number) =>
  new Intl.NumberFormat('es-AR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const f0 = nf(0);
const f1 = nf(1);
const f2 = nf(2);
export const dec1 = (v: number): string => f1.format(v);
export const dec2 = (v: number): string => f2.format(v);
/** Con signo, para los controles que van y vienen de cero. */
export const signed = (v: number): string => (v > 0 ? '+' : v < 0 ? '−' : '') + f0.format(Math.abs(v));
