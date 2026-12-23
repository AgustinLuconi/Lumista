import { useEffect, useRef } from 'react';
import type { Bitmap } from '@/core/bitmap';
import { renderText } from '@/core/text';
import type { Layer } from '@/core/types';
import { ctx2d } from '@/core/util';
import { Icon, type IconName } from '@/ui/icons';

const ADJ_ICONS: Record<string, IconName> = {
  curves: 'curves',
  levels: 'levels',
  hsl: 'drop',
  basic: 'sun',
  lut: 'cube',
  bw: 'bw',
  invert: 'invert',
};

/** Miniatura de los píxeles, ajustada a su contenido. `rev` la refresca cuando se pinta. */
export function BitmapThumb({ bmp, rev, mask }: { bmp: Bitmap; rev: number; mask?: 0 | 1 }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const N = 72;
    c.width = c.height = N;
    const g = ctx2d(c);
    g.clearRect(0, 0, N, N);
    if (mask !== undefined) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, N, N);
      if (mask && bmp.w === 1) {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, N, N);
      }
    }
    if (bmp.w > 1 || bmp.h > 1) {
      const s = Math.min(N / bmp.w, N / bmp.h);
      g.drawImage(bmp.forScale(s), (N - bmp.w * s) / 2, (N - bmp.h * s) / 2, bmp.w * s, bmp.h * s);
    }
  }, [bmp, rev, mask]);
  return <canvas ref={ref} className="size-full" />;
}

export function LayerThumb({ layer }: { layer: Layer }) {
  if (layer.type === 'raster') return <BitmapThumb bmp={layer.bmp} rev={layer.bmp.rev} />;
  if (layer.type === 'text') return <BitmapThumb bmp={renderText(layer.text)} rev={0} />;
  return (
    <span className="grid size-full place-items-center bg-panel2 text-ink">
      <Icon name={layer.type === 'group' ? 'group' : (ADJ_ICONS[layer.adj.kind] ?? 'adjust')} />
    </span>
  );
}
