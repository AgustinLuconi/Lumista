// Tono, saturación y luminosidad, para toda la imagen o por familia de color, y blanco y negro.
import { HUE_RANGES } from './defaults';
import type { BwAdj, HslAdj } from './types';

/** Cuánto pertenece un tono (grados) a la familia centrada en `center`: pleno hasta 15°, y se funde hasta 45°. */
export function rangeWeight(hue: number, center: number): number {
  let d = Math.abs(hue - center) % 360;
  if (d > 180) d = 360 - d;
  return d <= 15 ? 1 : d >= 45 ? 0 : (45 - d) / 30;
}

/** Factor de color para una saturación de -1 a 1. */
const satGain = (s: number): number => (s <= 0 ? Math.max(0, 1 + s) : 1 / (1 - 0.75 * Math.min(1, s)));

const N = 1536;

export function hslFn(a: HslAdj): ((d: Uint8ClampedArray) => void) | null {
  const { all } = a.ranges;
  if (HUE_RANGES.every((k) => !a.ranges[k].h && !a.ranges[k].s && !a.ranges[k].l)) return null;
  // Por cada tono (1536 pasos): giro, factor de saturación y luminosidad de su familia.
  const turn = new Float32Array(N);
  const gain = new Float32Array(N);
  const light = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const hue = (i * 360) / N;
    let h = all.h;
    let s = 1;
    for (let k = 1; k < 7; k++) {
      const w = rangeWeight(hue, (k - 1) * 60);
      if (!w) continue;
      const v = a.ranges[HUE_RANGES[k]!];
      h += v.h * w;
      s *= satGain((v.s / 100) * w);
      light[i]! += (v.l / 100) * w;
    }
    turn[i] = (h * N) / 360;
    gain[i] = s * satGain(all.s / 100);
  }
  const allL = all.l / 100;
  return (d) => {
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i]!;
      let g = d[i + 1]!;
      let b = d[i + 2]!;
      const max = r > g ? (r > b ? r : b) : g > b ? g : b;
      const min = r < g ? (r < b ? r : b) : g < b ? g : b;
      const c = max - min;
      let l = allL;
      if (c > 0) {
        let h =
          max === r
            ? ((g - b) / c) * 256
            : max === g
              ? 512 + ((b - r) / c) * 256
              : 1024 + ((r - g) / c) * 256;
        if (h < 0) h += N;
        const k = h | 0;
        // Los grises no son de ninguna familia: el cambio de luz entra de a poco.
        l += light[k]! * (c < 64 ? c / 64 : 1);
        const mid = (max + min) / 2;
        const room = 255 - Math.abs(max + min - 255);
        const c2 = Math.min(c * gain[k]!, Math.max(room, 0));
        const t = turn[k]!;
        if (t === 0) {
          if (c2 !== c) {
            const q = c2 / c;
            r = mid + (r - mid) * q;
            g = mid + (g - mid) * q;
            b = mid + (b - mid) * q;
          }
        } else {
          h = (h + t + N) % N;
          const lo = mid - c2 / 2;
          const s = (h / 256) | 0;
          const f = h / 256 - s;
          const up = lo + c2 * f;
          const dn = lo + c2 * (1 - f);
          const hi = lo + c2;
          if (s === 0) {
            r = hi;
            g = up;
            b = lo;
          } else if (s === 1) {
            r = dn;
            g = hi;
            b = lo;
          } else if (s === 2) {
            r = lo;
            g = hi;
            b = up;
          } else if (s === 3) {
            r = lo;
            g = dn;
            b = hi;
          } else if (s === 4) {
            r = up;
            g = lo;
            b = hi;
          } else {
            r = hi;
            g = lo;
            b = dn;
          }
        }
      }
      if (l > 0) {
        const q = l > 1 ? 1 : l;
        r += (255 - r) * q;
        g += (255 - g) * q;
        b += (255 - b) * q;
      } else if (l < 0) {
        const q = l < -1 ? 0 : 1 + l;
        r *= q;
        g *= q;
        b *= q;
      }
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
  };
}

/** Gris = mínimo + lo que suma el color secundario + lo que suma el primario, cada uno con su peso. */
export function bwFn(a: BwAdj): (d: Uint8ClampedArray) => void {
  const R = a.reds / 100;
  const Y = a.yellows / 100;
  const G = a.greens / 100;
  const C = a.cyans / 100;
  const B = a.blues / 100;
  const M = a.magentas / 100;
  return (d) => {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]!;
      const g = d[i + 1]!;
      const b = d[i + 2]!;
      let v: number;
      if (r >= g) {
        if (g >= b) v = b + (g - b) * Y + (r - g) * R;
        else if (r >= b) v = g + (b - g) * M + (r - b) * R;
        else v = g + (r - g) * M + (b - r) * B;
      } else if (r >= b) v = b + (r - b) * Y + (g - r) * G;
      else if (g >= b) v = r + (b - r) * C + (g - b) * G;
      else v = r + (g - r) * C + (b - g) * B;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  };
}
