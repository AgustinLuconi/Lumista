// Luz y color. La idea en todos los controles: el blanco y el negro no se cortan de golpe
// y los colores que se pasarían del rango pierden saturación en vez de quemarse.
import type { BasicAdj } from './types';

const LR = 0.2126;
const LG = 0.7152;
const LB = 0.0722;

const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Multiplica la luz; al aclarar, las luces se comprimen hacia el blanco sin llegar a cortarse. */
const push = (x: number, g: number): number =>
  g <= 1 ? g * x : (g * x) / Math.sqrt(1 + (g * g - 1) * x * x);

function sCurve(x: number, c: number): number {
  if (c < 0) return 0.5 + (x - 0.5) * (1 + 0.7 * c);
  const k = 1 + 1.2 * c;
  return x < 0.5 ? 0.5 * (2 * x) ** k : 1 - 0.5 * (2 * (1 - x)) ** k;
}

/** Tablas por canal: temperatura, tinte, exposición, brillo y contraste. */
export function basicTables(a: BasicAdj): [Float32Array, Float32Array, Float32Array] | null {
  if (!a.temperature && !a.tint && !a.exposure && !a.brightness && !a.contrast) return null;
  const t = a.temperature / 100;
  const m = a.tint / 100;
  const g = [
    Math.exp(0.32 * t + 0.1 * m),
    Math.exp(0.02 * t - 0.22 * m),
    Math.exp(-0.5 * t + 0.1 * m),
  ] as const;
  // La temperatura cambia el color, no la cantidad de luz.
  const norm = LR * g[0] + LG * g[1] + LB * g[2];
  const ev = 2 ** ((a.exposure / 100) * 2);
  const br = 2 ** ((-a.brightness / 100) * 0.8);
  const c = a.contrast / 100;
  const make = (k: number) =>
    Float32Array.from({ length: 256 }, (_, i) => {
      let y = toSrgb(push(toLinear(i / 255), (k / norm) * ev));
      if (br !== 1) y = y ** br;
      if (c) y = sCurve(y, c);
      return Math.min(255, Math.max(0, y * 255));
    });
  return [make(g[0]), make(g[1]), make(g[2])];
}

const T = 1024;
/** Por luminosidad: cuánto se multiplica el color para aclarar u oscurecer luces y sombras. */
function toneGain(a: BasicAdj): Float32Array | null {
  if (!a.highlights && !a.shadows) return null;
  const s = a.shadows / 100;
  const h = a.highlights / 100;
  return Float32Array.from({ length: T + 1 }, (_, i) => {
    const y = i / T;
    const y1 = y * (1 + (s > 0 ? 1.5 : 0.8) * s * (1 - y) ** 4);
    const y2 = h < 0 ? y1 * (1 + 0.24 * h * y1 ** 3) : 1 - (1 - y1) * (1 - 0.75 * h * y1 ** 3);
    return y > 0 ? y2 / y : 1 + 1.5 * Math.max(0, s);
  });
}

export function basicFn(a: BasicAdj): ((d: Uint8ClampedArray) => void) | null {
  const tab = basicTables(a);
  const tone = toneGain(a);
  const sat = a.saturation / 100;
  const vib = a.vibrance / 100;
  const color = sat !== 0 || vib !== 0;
  if (!tab && !tone && !color) return null;
  if (tab && !tone && !color)
    return (d) => {
      const [R, G, B] = tab;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = R[d[i]!]!;
        d[i + 1] = G[d[i + 1]!]!;
        d[i + 2] = B[d[i + 2]!]!;
      }
    };
  const id = Float32Array.from({ length: 256 }, (_, i) => i);
  const [R, G, B] = tab ?? [id, id, id];
  return (d) => {
    for (let i = 0; i < d.length; i += 4) {
      let r = R[d[i]!]!;
      let g = G[d[i + 1]!]!;
      let b = B[d[i + 2]!]!;
      let y = LR * r + LG * g + LB * b;
      if (tone) {
        const k = tone[(y * (T / 255) + 0.5) | 0]!;
        r *= k;
        g *= k;
        b *= k;
        y *= k;
      }
      let max = r > g ? (r > b ? r : b) : g > b ? g : b;
      let min = r < g ? (r < b ? r : b) : g < b ? g : b;
      if (color && max > min) {
        let k = 1 + sat;
        if (vib !== 0) {
          const s = (max - min) / max;
          if (vib > 0) {
            // Refuerza lo apagado, casi no toca lo que ya es intenso y cuida la piel (naranjas).
            let w = 1.3 * (1 - s);
            if (max === r && g > b) {
              const hue = (g - b) / (r - b);
              const skin = 1 - Math.abs(hue - 0.42) / 0.42;
              if (skin > 0) w *= 1 - 0.65 * skin;
            }
            k *= 1 + vib * w;
          } else k *= 1 + vib * 0.85 * (1 - 0.5 * s);
        }
        r = y + (r - y) * k;
        g = y + (g - y) * k;
        b = y + (b - y) * k;
        max = y + (max - y) * k;
        min = y + (min - y) * k;
      }
      // Fuera de rango: se acerca al gris de la misma luz, sin cambiar el tono.
      if (max > 255 || min < 0) {
        let q = 1;
        if (max > 255) q = y >= 255 ? 0 : (255 - y) / (max - y);
        if (min < 0) q = Math.min(q, y / (y - min));
        r = y + (r - y) * q;
        g = y + (g - y) * q;
        b = y + (b - y) * q;
      }
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
  };
}
