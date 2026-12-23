// Dibuja capas de texto. El resultado queda en caché mientras no cambien las propiedades.
import type { TextLayer, TextProps } from './types';
import { Bitmap } from './bitmap';
import { createCanvas, ctx2d } from './util';

const cache = new WeakMap<TextProps, Bitmap>();
let measure: CanvasRenderingContext2D | null = null;

export const cssFont = (t: TextProps): string =>
  `${t.italic ? 'italic ' : ''}${t.weight} ${t.size}px "${t.font}", system-ui, sans-serif`;

type SpacedCtx = CanvasRenderingContext2D & { letterSpacing?: string };

export function renderText(t: TextProps): Bitmap {
  const hit = cache.get(t);
  if (hit) return hit;
  measure ??= ctx2d(createCanvas(1, 1), true);
  const setup = (g: SpacedCtx) => {
    g.font = cssFont(t);
    g.letterSpacing = `${(t.spacing / 1000) * t.size}px`;
    g.textBaseline = 'alphabetic';
  };
  setup(measure);
  const lines = (t.text || ' ').split('\n');
  const widths = lines.map((l) => measure!.measureText(l || ' ').width);
  const line = t.outline ? (t.outline.width / 100) * t.size : 0;
  const pad = Math.ceil(t.size * (t.shadow ? 0.4 : 0.25) + line);
  const w = Math.max(...widths, 1);
  const lh = t.size * t.lineHeight;
  const h = lh * lines.length;
  const bmp = new Bitmap([Math.min(8192, Math.ceil(w) + pad * 2), Math.min(8192, Math.ceil(h) + pad * 2)]);
  const g = bmp.ctx;
  setup(g);
  const draw = (paint: (text: string, x: number, y: number) => void) =>
    lines.forEach((l, i) => {
      const x = t.align === 'left' ? 0 : t.align === 'right' ? w - widths[i]! : (w - widths[i]!) / 2;
      paint(l, pad + x, pad + lh * i + lh / 2 + t.size * 0.35);
    });
  if (t.shadow) {
    g.shadowColor =
      t.shadow.color +
      Math.round(t.shadow.strength * 2.55)
        .toString(16)
        .padStart(2, '0');
    g.shadowBlur = t.size * 0.14;
    g.shadowOffsetY = t.size * 0.05;
  }
  if (t.outline) {
    g.lineJoin = 'round';
    g.lineWidth = line * 2;
    g.strokeStyle = t.outline.color;
    draw((l, x, y) => g.strokeText(l, x, y));
    // La sombra ya salió del contorno.
    g.shadowColor = 'transparent';
  }
  g.fillStyle = t.color;
  draw((l, x, y) => g.fillText(l, x, y));
  cache.set(t, bmp);
  return bmp;
}

/** Vuelve a dibujar cuando terminó de cargar una fuente. */
export async function loadFont(t: TextProps): Promise<boolean> {
  if (!document.fonts || document.fonts.check(cssFont(t))) return false;
  try {
    await document.fonts.load(cssFont(t), t.text);
    return true;
  } catch {
    return false;
  }
}

export const textSize = (l: TextLayer): [number, number] => {
  const b = renderText(l.text);
  return [b.w, b.h];
};
