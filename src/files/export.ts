// Exportar la imagen final: dibujar al tamaño pedido, codificar y estimar cuánto va a pesar.
import { compose, renderRegion } from '@/core/compose';
import { MAX_SIDE } from '@/core/editor';
import { rect } from '@/core/rect';
import type { Doc } from '@/core/types';
import { canvasToBlob, clamp, createCanvas, ctx2d } from '@/core/util';

export type ImageFormat = 'jpg' | 'png' | 'webp';
export type ExportFormat = ImageFormat | 'psd' | 'lumista';
export const isImage = (f: ExportFormat): f is ImageFormat => f !== 'psd' && f !== 'lumista';

export const MIME: Record<ImageFormat, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export type SizeId = '100' | '50' | '2048' | '1080' | 'custom';

/** Medidas finales. Los tamaños por lado mayor nunca agrandan. */
export function exportSize(w: number, h: number, id: SizeId, custom: number): [number, number] {
  const s =
    id === '100'
      ? 1
      : id === '50'
        ? 0.5
        : id === 'custom'
          ? custom / w
          : Math.min(1, Number(id) / Math.max(w, h));
  const k = clamp(s, 1 / Math.min(w, h), MAX_SIDE / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/**
 * Dibuja una zona del documento ya llevado a w × h. Va por mosaicos: los canvas temporales quedan chicos.
 * `bg` rellena lo transparente.
 */
export function renderAt(
  doc: Doc,
  w: number,
  h: number,
  bg: string | null,
  r = rect(0, 0, w, h),
): HTMLCanvasElement {
  let out: HTMLCanvasElement;
  if (w === doc.width && h === doc.height) out = renderRegion(doc.layers, r);
  else {
    out = createCanvas(r.w, r.h);
    const g = ctx2d(out, true);
    const T = 1024;
    const tile = createCanvas(Math.min(T, r.w), Math.min(T, r.h));
    const tg = ctx2d(tile, true);
    for (let y = 0; y < r.h; y += T)
      for (let x = 0; x < r.w; x += T) {
        const vp = [w / doc.width, 0, 0, h / doc.height, -r.x - x, -r.y - y] as const;
        compose(tg, doc.layers, vp, rect(0, 0, tile.width, tile.height));
        g.drawImage(tile, x, y);
      }
    tile.width = 0;
  }
  if (bg) {
    const g = ctx2d(out, true);
    g.globalCompositeOperation = 'destination-over';
    g.fillStyle = bg;
    g.fillRect(0, 0, out.width, out.height);
    g.globalCompositeOperation = 'source-over';
  }
  return out;
}

export interface ImageOptions {
  format: ImageFormat;
  /** 0..100, para JPG y WebP. */
  quality: number;
  w: number;
  h: number;
  /** Fondo para el JPG, que no tiene transparencia. */
  bg: string;
}

export async function exportImage(doc: Doc, o: ImageOptions): Promise<Blob> {
  const c = renderAt(doc, o.w, o.h, o.format === 'jpg' ? o.bg : null);
  try {
    return await canvasToBlob(c, MIME[o.format], o.quality / 100);
  } finally {
    // Se devuelve la memoria ya, sin esperar al recolector.
    c.width = 0;
  }
}

/** Muestra para estimar el peso: la imagen entera si es chica, o recortes repartidos a tamaño real. */
export interface Sample {
  canvas: HTMLCanvasElement;
  /** Cuántas veces más grande es la imagen final. */
  factor: number;
}
const FULL = 1.6e6;
const CROP = 320;

export function takeSample(doc: Doc, w: number, h: number, bg: string | null): Sample {
  if (w * h <= FULL) return { canvas: renderAt(doc, w, h, bg), factor: 1 };
  const nx = Math.min(4, Math.max(1, Math.floor(w / CROP)));
  const ny = Math.min(4, Math.max(1, Math.floor(h / CROP)));
  const cw = Math.min(CROP, w);
  const ch = Math.min(CROP, h);
  const canvas = createCanvas(nx * cw, ny * ch);
  const g = ctx2d(canvas, true);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = Math.round(((w - cw) * (i + 0.5)) / nx);
      const y = Math.round(((h - ch) * (j + 0.5)) / ny);
      const t = renderAt(doc, w, h, bg, rect(x, y, cw, ch));
      g.drawImage(t, i * cw, j * ch);
      t.width = 0;
    }
  return { canvas, factor: (w * h) / (canvas.width * canvas.height) };
}

/** Peso aproximado en bytes. */
export async function estimate(s: Sample, format: ImageFormat, quality: number): Promise<number> {
  const b = await canvasToBlob(s.canvas, MIME[format], quality / 100);
  return b.size * s.factor;
}

/** true si algún píxel de la muestra deja ver a través. */
export function hasAlpha(c: HTMLCanvasElement): boolean {
  const d = ctx2d(c, true).getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]! < 255) return true;
  return false;
}

let webp: boolean | null = null;
/** Safari no sabe escribir WebP: devuelve un PNG sin avisar. */
export const canWebp = (): boolean =>
  (webp ??= createCanvas(1, 1).toDataURL('image/webp').startsWith('data:image/webp'));

export function formatBytes(n: number): string {
  const f = (v: number, d: number) => v.toLocaleString('es-AR', { maximumFractionDigits: d });
  if (n < 1000) return `${f(n, 0)} bytes`;
  if (n < 1e6) return `${f(n / 1000, 0)} KB`;
  return `${f(n / 1e6, 1)} MB`;
}
