// Lo que hay debajo de una capa de ajuste: para su histograma y sus miniaturas.
import { useEffect, useState } from 'react';
import { histogram, type Histogram } from '@/core/adjust/histogram';
import { compose } from '@/core/compose';
import { editor, useEditor } from '@/core/editor';
import { rect } from '@/core/rect';
import type { Layer } from '@/core/types';
import { createCanvas, ctx2d, debounce } from '@/core/util';

/** Las capas sin la indicada ni las que tiene encima. null si no está. */
export function layersBelow(layers: readonly Layer[], id: string): readonly Layer[] | null {
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]!;
    if (l.id === id) return layers.slice(0, i);
    if (l.type === 'group') {
      const inner = layersBelow(l.children, id);
      if (inner) return [...layers.slice(0, i), { ...l, children: inner }];
    }
  }
  return null;
}

/** Imagen chica de lo que hay debajo de la capa (o de todo, sin id). */
function render(id: string | null, side: number): HTMLCanvasElement | null {
  const { doc } = editor.state;
  if (!doc) return null;
  const layers = id ? layersBelow(doc.layers, id) : doc.layers;
  if (!layers) return null;
  const s = Math.min(1, side / Math.max(doc.width, doc.height));
  const c = createCanvas(doc.width * s, doc.height * s);
  const { width: w, height: h } = c;
  compose(ctx2d(c, true), layers, [w / doc.width, 0, 0, h / doc.height, 0, 0], rect(0, 0, w, h));
  return c;
}

/** Imagen chica que se actualiza sola un ratito después de cada cambio. */
export function useSmall(id: string | null, side: number): HTMLCanvasElement | null {
  const [c, set] = useState<HTMLCanvasElement | null>(() => render(id, side));
  useEffect(() => {
    const run = debounce(() => set(render(id, side)), 250);
    const stop = useEditor.subscribe((s, p) => {
      if (s.rev !== p.rev || s.doc !== p.doc) run();
    });
    return () => {
      stop();
      run.cancel();
    };
  }, [id, side]);
  return c;
}

export function useHistogram(id: string): Histogram | null {
  const c = useSmall(id, 480);
  const [h, set] = useState<{ of: HTMLCanvasElement | null; h: Histogram | null }>({ of: null, h: null });
  if (h.of !== c)
    set({ of: c, h: c && histogram(ctx2d(c, true).getImageData(0, 0, c.width, c.height).data) });
  return h.h;
}
