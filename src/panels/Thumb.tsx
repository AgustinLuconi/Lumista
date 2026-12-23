import { useEffect, useRef } from 'react';
import type { Bitmap } from '@/core/bitmap';
import { renderText } from '@/core/text';
import type { Doc, Layer, LayerMask } from '@/core/types';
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
export function BitmapThumb({ bmp, rev }: { bmp: Bitmap; rev: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const N = 72;
    c.width = c.height = N;
    const g = ctx2d(c);
    g.clearRect(0, 0, N, N);
    if (bmp.w > 1 || bmp.h > 1) {
      const s = Math.min(N / bmp.w, N / bmp.h);
      g.drawImage(bmp.forScale(s), (N - bmp.w * s) / 2, (N - bmp.h * s) / 2, bmp.w * s, bmp.h * s);
    }
  }, [bmp, rev]);
  return <canvas ref={ref} className="size-full" />;
}

/** La máscara en su lugar del documento: blanco se ve, negro no. */
export function MaskThumb({ mask, doc, rev }: { mask: LayerMask; doc: Doc; rev: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = doc;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const N = 72;
    const s = Math.min(N / width, N / height);
    c.width = Math.max(1, Math.round(width * s));
    c.height = Math.max(1, Math.round(height * s));
    const g = ctx2d(c);
    g.fillStyle = mask.outside ? '#fff' : '#000';
    g.fillRect(0, 0, c.width, c.height);
    g.setTransform(s, 0, 0, s, mask.x * s, mask.y * s);
    g.fillStyle = '#000';
    g.fillRect(0, 0, mask.bmp.w, mask.bmp.h);
    g.drawImage(mask.bmp.forScale(s), 0, 0, mask.bmp.w, mask.bmp.h);
  }, [mask, width, height, rev]);
  return <canvas ref={ref} className="size-full bg-[#444a55] object-contain" />;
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
