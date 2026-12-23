// Compositor: junta las capas en un canvas, a cualquier escala y solo en la zona pedida.
// Lo usan la vista (a la resolución de la pantalla), exportar, combinar capas y las herramientas que leen "todas las capas".
import { compileAdjustment } from './adjust/apply';
import type { Bitmap } from './bitmap';
import { intersect, isEmpty, mapRect, mul, rect, rotation, roundOut, scaleOf, translate } from './rect';
import { renderText } from './text';
import type { AdjustLayer, Doc, Layer, LayerMask, Matrix, Rect, TextLayer } from './types';
import { createCanvas, ctx2d } from './util';

export interface ComposeOptions {
  /** Transformación provisoria de capas (mientras se mueven o escalan), en coordenadas del documento. */
  preview?: ReadonlyMap<string, Matrix> | null;
  /** Capas que no se dibujan (por ejemplo, el texto que se está escribiendo). */
  skip?: ReadonlySet<string> | null;
}

/** Canvas temporales reutilizables, del tamaño del destino. */
class Pool {
  private free: HTMLCanvasElement[] = [];
  take(w: number, h: number, r: Rect): CanvasRenderingContext2D {
    const c = this.free.pop() ?? createCanvas(w, h);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = ctx2d(c, true);
    g.save();
    g.beginPath();
    g.rect(r.x, r.y, r.w, r.h);
    g.clip();
    g.clearRect(r.x, r.y, r.w, r.h);
    return g;
  }
  give(g: CanvasRenderingContext2D): void {
    g.restore();
    this.free.push(g.canvas);
    if (this.free.length > 6) this.free.shift();
  }
}
const pool = new Pool();

export const textMatrix = (l: TextLayer): Matrix => {
  const b = renderText(l.text);
  return mul(translate(l.cx, l.cy), mul(rotation(l.angle), translate(-b.w / 2, -b.h / 2)));
};

/** Zona del documento que ocupa una capa (null = todo, como en los ajustes). */
export function layerBounds(l: Layer): Rect | null {
  switch (l.type) {
    case 'raster':
      return rect(l.x, l.y, l.bmp.w, l.bmp.h);
    case 'text': {
      const b = renderText(l.text);
      return mapRect(textMatrix(l), rect(0, 0, b.w, b.h));
    }
    case 'adjust':
      return null;
    case 'group': {
      let r: Rect | null = null;
      for (const c of l.children) {
        const b = layerBounds(c);
        if (b && !isEmpty(b))
          r = r
            ? {
                x: Math.min(r.x, b.x),
                y: Math.min(r.y, b.y),
                w: Math.max(r.x + r.w, b.x + b.w) - Math.min(r.x, b.x),
                h: Math.max(r.y + r.h, b.y + b.h) - Math.min(r.y, b.y),
              }
            : b;
      }
      return r;
    }
  }
}

class Composer {
  private w: number;
  private h: number;
  constructor(
    private r: Rect,
    private vp: Matrix,
    private opts: ComposeOptions,
    target: HTMLCanvasElement,
  ) {
    this.w = target.width;
    this.h = target.height;
  }

  private take = () => pool.take(this.w, this.h, this.r);

  private blit(g: CanvasRenderingContext2D, src: CanvasRenderingContext2D): void {
    const { x, y, w, h } = this.r;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(src.canvas, x, y, w, h, x, y, w, h);
  }

  private bitmap(g: CanvasRenderingContext2D, b: Bitmap, m: Matrix): void {
    const full = mul(this.vp, m);
    if (isEmpty(intersect(this.r, mapRect(full, rect(0, 0, b.w, b.h))))) return;
    const s = scaleOf(full);
    const [a, bb, c, d, e, f] = full;
    g.setTransform(a, bb, c, d, e, f);
    const straight = Math.abs(bb) < 1e-9 && Math.abs(c) < 1e-9;
    g.imageSmoothingEnabled = !(straight && (s >= 2 || Math.abs(s - 1) < 1e-9));
    g.imageSmoothingQuality = 'low';
    g.drawImage(b.forScale(s), 0, 0, b.w, b.h);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  private applyMask(g: CanvasRenderingContext2D, mask: LayerMask, m: Matrix): void {
    const t = this.take();
    this.bitmap(t, mask.bmp, mul(m, translate(mask.x, mask.y)));
    if (mask.outside === 1) {
      // Todo lo que está fuera del bitmap se ve: se suma el complemento de la zona que ocupa.
      const o = this.take();
      o.fillStyle = '#fff';
      o.fillRect(this.r.x, this.r.y, this.r.w, this.r.h);
      const [a, b, c, d, e, f] = mul(this.vp, mul(m, translate(mask.x, mask.y)));
      o.globalCompositeOperation = 'destination-out';
      o.setTransform(a, b, c, d, e, f);
      o.fillRect(0, 0, mask.bmp.w, mask.bmp.h);
      t.globalCompositeOperation = 'lighter';
      this.blit(t, o);
      pool.give(o);
    }
    g.globalCompositeOperation = 'destination-in';
    this.blit(g, t);
    g.globalCompositeOperation = 'source-over';
    pool.give(t);
  }

  /** Pilas de capas; `outer` es la transformación provisoria heredada de un grupo. */
  stack(g: CanvasRenderingContext2D, layers: readonly Layer[], outer: Matrix): void {
    for (let i = 0; i < layers.length;) {
      const base = layers[i]!;
      let j = i + 1;
      while (j < layers.length && layers[j]!.clip) j++;
      const clipped = base.type === 'adjust' ? [] : layers.slice(i + 1, j).filter((l) => l.visible);
      if (base.type === 'adjust') j = i + 1;
      i = j;
      if (!base.visible) continue;
      if (!clipped.length) {
        this.layer(g, base, outer);
        continue;
      }
      const t = this.take();
      this.content(t, base, outer);
      const alpha = this.take();
      this.blit(alpha, t);
      for (const l of clipped) this.layer(t, l, outer);
      t.globalCompositeOperation = 'destination-in';
      this.blit(t, alpha);
      pool.give(alpha);
      this.mix(g, t, base);
      pool.give(t);
    }
  }

  private mix(g: CanvasRenderingContext2D, src: CanvasRenderingContext2D, l: Layer): void {
    g.globalAlpha = l.opacity;
    g.globalCompositeOperation = l.blend;
    this.blit(g, src);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  private matrix(l: Layer, outer: Matrix): Matrix {
    const p = this.opts.preview?.get(l.id);
    return p ? mul(outer, p) : outer;
  }

  /** Dibuja los píxeles de una capa ya enmascarados, sin opacidad ni fusión, en un canvas vacío. */
  private content(t: CanvasRenderingContext2D, l: Layer, outer: Matrix): void {
    if (this.opts.skip?.has(l.id)) return;
    const m = this.matrix(l, outer);
    if (l.type === 'raster') this.bitmap(t, l.bmp, mul(m, translate(l.x, l.y)));
    else if (l.type === 'text') this.bitmap(t, renderText(l.text), mul(m, textMatrix(l)));
    else if (l.type === 'group') this.stack(t, l.children, m);
    if (l.mask?.enabled) this.applyMask(t, l.mask, m);
  }

  private layer(g: CanvasRenderingContext2D, l: Layer, outer: Matrix): void {
    if (!l.visible || l.opacity <= 0 || this.opts.skip?.has(l.id)) return;
    if (l.type === 'adjust') return this.adjust(g, l, outer);
    const masked = l.mask?.enabled;
    if (l.type === 'group') {
      // Grupo "transparente": sus capas se mezclan directo con lo de abajo, como en Photoshop.
      if (!masked && l.opacity === 1 && l.blend === 'source-over')
        return this.stack(g, l.children, this.matrix(l, outer));
    } else if (!masked) {
      g.globalAlpha = l.opacity;
      g.globalCompositeOperation = l.blend;
      this.content(g, l, outer);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      return;
    }
    const t = this.take();
    this.content(t, l, outer);
    this.mix(g, t, l);
    pool.give(t);
  }

  private adjust(g: CanvasRenderingContext2D, l: AdjustLayer, outer: Matrix): void {
    const { x, y, w, h } = this.r;
    const img = g.getImageData(x, y, w, h);
    compileAdjustment(l.adj)(img.data);
    // El ajuste se pinta opaco y "encima de lo que hay": así no toca la transparencia.
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) d[i] = 255;
    const t = this.take();
    t.putImageData(img, x, y);
    if (l.mask?.enabled) this.applyMask(t, l.mask, this.matrix(l, outer));
    if (l.blend === 'source-over') {
      g.globalAlpha = l.opacity;
      g.globalCompositeOperation = 'source-atop';
      this.blit(g, t);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    } else {
      const before = this.take();
      this.blit(before, g);
      this.mix(g, t, l);
      g.globalCompositeOperation = 'destination-in';
      this.blit(g, before);
      g.globalCompositeOperation = 'source-over';
      pool.give(before);
    }
    pool.give(t);
  }
}

/**
 * Dibuja las capas en `g`. `vp` lleva del documento al canvas de destino y `region` (en píxeles del destino)
 * es la única zona que se toca; se borra antes de dibujar.
 */
export function compose(
  g: CanvasRenderingContext2D,
  layers: readonly Layer[],
  vp: Matrix,
  region: Rect,
  opts: ComposeOptions = {},
): void {
  const r = intersect(roundOut(region), rect(0, 0, g.canvas.width, g.canvas.height));
  if (isEmpty(r)) return;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.beginPath();
  g.rect(r.x, r.y, r.w, r.h);
  g.clip();
  g.clearRect(r.x, r.y, r.w, r.h);
  new Composer(r, vp, opts, g.canvas).stack(g, layers, [1, 0, 0, 1, 0, 0]);
  g.restore();
}

/** Zona del documento a tamaño real, en un canvas nuevo (coordenadas enteras). */
export function renderRegion(layers: readonly Layer[], r: Rect, opts?: ComposeOptions): HTMLCanvasElement {
  const out = createCanvas(r.w, r.h);
  const og = ctx2d(out, true);
  const T = 1024;
  if (r.w <= T && r.h <= T) {
    compose(og, layers, translate(-r.x, -r.y), rect(0, 0, r.w, r.h), opts);
    return out;
  }
  // Por mosaicos: los canvas temporales quedan chicos aunque la foto sea enorme.
  const tile = createCanvas(T, T);
  const tg = ctx2d(tile, true);
  for (let y = 0; y < r.h; y += T)
    for (let x = 0; x < r.w; x += T) {
      compose(tg, layers, translate(-r.x - x, -r.y - y), rect(0, 0, T, T), opts);
      og.drawImage(tile, x, y);
    }
  return out;
}

export const renderDoc = (doc: Doc): HTMLCanvasElement =>
  renderRegion(doc.layers, rect(0, 0, doc.width, doc.height));

/** Miniatura del documento. */
export function renderThumb(doc: Doc, max: number): HTMLCanvasElement {
  const s = Math.min(1, max / Math.max(doc.width, doc.height));
  const c = createCanvas(doc.width * s, doc.height * s);
  compose(
    ctx2d(c, true),
    doc.layers,
    [c.width / doc.width, 0, 0, c.height / doc.height, 0, 0],
    rect(0, 0, c.width, c.height),
  );
  return c;
}
