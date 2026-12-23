// Color y píxeles de lo que se ve.
import { renderRegion } from '@/core/compose';
import { editor } from '@/core/editor';
import { rect } from '@/core/rect';
import type { Doc, Layer } from '@/core/types';
import { ctx2d } from '@/core/util';

const hex = (v: number) => v.toString(16).padStart(2, '0');

/** Color visible en un punto, o null si es transparente o está afuera. */
export function colorAt(x: number, y: number): string | null {
  const { width, height, layers } = editor.doc;
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const c = renderRegion(layers, rect(Math.floor(x), Math.floor(y), 1, 1));
  const [r, g, b, a] = ctx2d(c, true).getImageData(0, 0, 1, 1).data;
  return a ? `#${hex(r!)}${hex(g!)}${hex(b!)}` : null;
}

let cached: { layers: readonly Layer[]; rev: number; data: ImageData } | null = null;
/** Píxeles del documento entero, de todas las capas o solo de la activa. Queda en memoria hasta el próximo cambio. */
export function docPixels(doc: Doc, only: Layer | null): ImageData {
  const layers = only
    ? [{ ...only, visible: true, opacity: 1, blend: 'source-over' as const, clip: false }]
    : doc.layers;
  const { rev } = editor.state;
  if (!only && cached?.layers === layers && cached.rev === rev) return cached.data;
  const c = renderRegion(layers, rect(0, 0, doc.width, doc.height));
  const data = ctx2d(c, true).getImageData(0, 0, c.width, c.height);
  cached = only ? null : { layers, rev, data };
  return data;
}
export const dropDocPixels = (): void => {
  cached = null;
};
