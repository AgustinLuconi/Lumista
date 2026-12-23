// Píxeles de una capa o máscara: un canvas en memoria normal (no en la placa de video) más versiones
// achicadas que se recalculan solo donde cambió. Con eso, ver una foto de 24 MP cuesta lo mismo que ver una chica.
import type { Rect } from './types';
import { createCanvas, ctx2d, uid } from './util';
import { intersect, isEmpty, rect, union } from './rect';

export class Bitmap {
  readonly id = uid('b');
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  /** Aumenta con cada cambio de píxeles (para guardar solo lo que cambió y refrescar miniaturas). */
  rev = 0;
  private mips: { canvas: HTMLCanvasElement; dirty: Rect | null }[] = [];

  constructor(source: HTMLCanvasElement | readonly [number, number]) {
    if (source instanceof HTMLCanvasElement) this.canvas = source;
    else this.canvas = createCanvas(source[0], source[1]);
    this.ctx = ctx2d(this.canvas, true);
  }

  static from(src: CanvasImageSource, w: number, h: number): Bitmap {
    const b = new Bitmap([w, h]);
    b.ctx.imageSmoothingQuality = 'high';
    b.ctx.drawImage(src, 0, 0, b.w, b.h);
    return b;
  }

  get w(): number {
    return this.canvas.width;
  }
  get h(): number {
    return this.canvas.height;
  }
  get bytes(): number {
    return this.w * this.h * 4;
  }

  clone(): Bitmap {
    return Bitmap.from(this.canvas, this.w, this.h);
  }

  /** Avisar que cambiaron píxeles (coordenadas del bitmap). */
  touch(r: Rect = rect(0, 0, this.w, this.h)): void {
    this.rev++;
    const c = intersect(r, rect(0, 0, this.w, this.h));
    if (isEmpty(c)) return;
    for (const m of this.mips) m.dirty = union(m.dirty, c);
  }

  /**
   * Imagen para dibujar a la escala pedida: el original o una mitad, un cuarto, etc.
   * Siempre se dibuja estirada al tamaño del original, así que no hace falta saber cuál vino.
   */
  forScale(scale: number): HTMLCanvasElement {
    let level = 0;
    while (scale <= 0.5 && Math.min(this.w, this.h) >> (level + 1) >= 16 && level < 8) {
      scale *= 2;
      level++;
    }
    return level === 0 ? this.canvas : this.mip(level);
  }

  private mip(level: number): HTMLCanvasElement {
    const i = level - 1;
    let m = this.mips[i];
    if (!m) {
      const f = 2 ** level;
      m = {
        canvas: createCanvas(Math.ceil(this.w / f), Math.ceil(this.h / f)),
        dirty: rect(0, 0, this.w, this.h),
      };
      // Los niveles se crean en orden.
      if (level > 1) this.mip(level - 1);
      this.mips[i] = m;
    }
    if (m.dirty) {
      const src = level === 1 ? this.canvas : this.mip(level - 1);
      const sx = this.w / m.canvas.width;
      const sy = this.h / m.canvas.height;
      const d = m.dirty;
      m.dirty = null;
      const x0 = Math.max(0, Math.floor(d.x / sx) - 1);
      const y0 = Math.max(0, Math.floor(d.y / sy) - 1);
      const x1 = Math.min(m.canvas.width, Math.ceil((d.x + d.w) / sx) + 1);
      const y1 = Math.min(m.canvas.height, Math.ceil((d.y + d.h) / sy) + 1);
      const g = ctx2d(m.canvas, true);
      g.save();
      g.beginPath();
      g.rect(x0, y0, x1 - x0, y1 - y0);
      g.clip();
      g.clearRect(x0, y0, x1 - x0, y1 - y0);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'low';
      g.drawImage(src, 0, 0, m.canvas.width, m.canvas.height);
      g.restore();
    }
    return m.canvas;
  }

  /** Libera las versiones achicadas (por ejemplo, de capas que quedaron solo en el historial). */
  dropMips(): void {
    this.mips = [];
  }
}
