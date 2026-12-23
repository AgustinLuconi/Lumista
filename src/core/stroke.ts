// Motor de pinceles. Los toques se acumulan en una capa aparte y se mezclan una sola vez con la opacidad
// elegida, así un trazo que se cruza a sí mismo no se oscurece (como en Photoshop).
import { editor } from './editor';
import { PixelEdit, type Target } from './pixel-edit';
import { intersect, isEmpty, rect, roundOut, union } from './rect';
import { selectionCanvas } from './selection';
import type { Rect } from './types';
import { clamp, createCanvas, ctx2d } from './util';

const TILE = 256;

export interface BrushSettings {
  /** Diámetro en píxeles del documento. */
  size: number;
  /** 0..1 (1 = borde duro). */
  hardness: number;
  /** 0..1, de todo el trazo. */
  opacity: number;
  /** 0..1, de cada toque. */
  flow: number;
}

export type StrokeMode =
  | { kind: 'color'; color: string }
  | { kind: 'erase' }
  /**
   * Pinta con otro contenido (clonar, aclarar…). `fill` devuelve un canvas del tamaño de la zona con lo que
   * se vería con el pincel al 100 %; `before` son los píxeles de la capa antes del trazo.
   * `atop`: no cambia la transparencia de la capa (aclarar un borde suave no lo engorda).
   */
  | {
      kind: 'fill';
      fill: (r: Rect, before: () => HTMLCanvasElement) => CanvasImageSource;
      atop?: boolean;
    };

/** Perfil de opacidad del pincel: t va de 0 (centro) a 1 (borde). */
export function falloff(t: number, hardness: number): number {
  if (t >= 1) return 0;
  if (t <= hardness) return 1;
  const k = (t - hardness) / (1 - hardness || 1e-6);
  return 1 - k * k * (3 - 2 * k);
}

/** Sello del pincel: solo importa su alfa; el color se pone al mezclar, para que salga exacto. */
export function makeStamp(size: number, hardness: number): HTMLCanvasElement {
  const n = Math.ceil(size) + 2;
  const c = createCanvas(n, n);
  const g = ctx2d(c, true);
  const R = size / 2;
  // Al menos un píxel de borde suave, para que no se vean dientes.
  const h = Math.min(hardness, Math.max(0, 1 - 1.2 / Math.max(R, 1)));
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, Math.max(R, 0.6));
  g.fillStyle = '#fff';
  g.fillRect(0, 0, n, n);
  for (let i = 0; i <= 24; i++) {
    const t = i <= 1 ? i * h : h + ((1 - h) * (i - 1)) / 23;
    grad.addColorStop(clamp(t, 0, 1), `rgba(0,0,0,${falloff(t, h)})`);
  }
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  return c;
}

export class Stroke {
  readonly edit: PixelEdit;
  private tiles = new Map<string, { r: Rect; c: HTMLCanvasElement; sel: HTMLCanvasElement | null }>();
  private stamp: HTMLCanvasElement;
  private last: { x: number; y: number; p: number } | null = null;
  private rest = 0;
  private pending: Rect | null = null;
  private raf = 0;
  /** Zona total pintada. */
  area: Rect | null = null;

  constructor(
    target: Target,
    private brush: BrushSettings,
    private mode: StrokeMode,
  ) {
    this.edit = new PixelEdit(target);
    // En una máscara solo importa cuánto se ve: los colores claros muestran y los oscuros ocultan.
    if (target.isMask && mode.kind === 'color') this.mode = maskMode(mode.color);
    this.stamp = makeStamp(brush.size, brush.hardness);
  }

  /** Agrega un punto; los toques se reparten a distancia pareja desde el anterior. */
  to(x: number, y: number, pressure = 1): void {
    const step = Math.max(0.5, this.brush.size * (this.brush.hardness > 0.8 ? 0.08 : 0.12));
    if (!this.last) {
      this.dab(x, y, pressure);
      this.last = { x, y, p: pressure };
      this.rest = step;
    } else {
      const { x: x0, y: y0, p: p0 } = this.last;
      const len = Math.hypot(x - x0, y - y0);
      let d = this.rest;
      while (d <= len) {
        const t = d / len;
        this.dab(x0 + (x - x0) * t, y0 + (y - y0) * t, p0 + (pressure - p0) * t);
        d += step;
      }
      this.rest = d - len;
      this.last = { x, y, p: pressure };
    }
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }

  private dab(x: number, y: number, pressure: number): void {
    const n = this.stamp.width * (pressure < 1 ? Math.max(0.15, pressure) : 1);
    const r = intersect(roundOut(rect(x - n / 2, y - n / 2, n, n)), this.edit.limit);
    if (isEmpty(r)) return;
    const T = roundOut(r, TILE);
    for (let ty = T.y; ty < T.y + T.h; ty += TILE)
      for (let tx = T.x; tx < T.x + T.w; tx += TILE) {
        const k = `${tx},${ty}`;
        let t = this.tiles.get(k);
        if (!t) {
          const tr = rect(tx, ty, TILE, TILE);
          const { sel } = editor.state;
          t = { r: tr, c: createCanvas(TILE, TILE), sel: sel ? selectionCanvas(sel, tr) : null };
          this.tiles.set(k, t);
        }
        const g = ctx2d(t.c, true);
        g.globalAlpha = this.brush.flow;
        g.drawImage(this.stamp, x - n / 2 - tx, y - n / 2 - ty, n, n);
      }
    this.pending = union(this.pending, r);
    this.area = union(this.area, r);
  }

  /** Mezcla lo nuevo con la capa. */
  flush(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (!this.pending) return;
    const r = this.edit.touch(this.pending);
    this.pending = null;
    if (isEmpty(r)) return;
    this.edit.restore(r);
    const g = this.edit.ctx;
    g.globalAlpha = this.brush.opacity;
    g.globalCompositeOperation =
      this.mode.kind === 'erase'
        ? 'destination-out'
        : this.mode.kind === 'fill' && this.mode.atop
          ? 'source-atop'
          : 'source-over';
    for (const t of this.tiles.values()) {
      const i = intersect(r, t.r);
      if (isEmpty(i)) continue;
      const ink = this.ink(t, i);
      g.drawImage(ink, 0, 0, i.w, i.h, i.x, i.y, i.w, i.h);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    this.edit.changed(r);
  }

  private ink(
    t: { r: Rect; c: HTMLCanvasElement; sel: HTMLCanvasElement | null },
    i: Rect,
  ): HTMLCanvasElement {
    const c = createCanvas(i.w, i.h);
    const g = ctx2d(c, true);
    g.drawImage(t.c, t.r.x - i.x, t.r.y - i.y);
    if (t.sel) {
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(t.sel, t.r.x - i.x, t.r.y - i.y);
    }
    if (this.mode.kind === 'color') {
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = this.mode.color;
      g.fillRect(0, 0, c.width, c.height);
    } else if (this.mode.kind === 'fill') {
      g.globalCompositeOperation = 'source-in';
      g.drawImage(
        this.mode.fill(i, () => this.edit.before(i)),
        0,
        0,
      );
    }
    return c;
  }

  /** Alfa pintado (0..255) en una zona, antes de la opacidad: sirve como máscara (corrector, borrar objeto). */
  alpha(r: Rect): Uint8Array {
    const c = createCanvas(r.w, r.h);
    const g = ctx2d(c, true);
    for (const t of this.tiles.values()) g.drawImage(t.c, t.r.x - r.x, t.r.y - r.y);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const out = new Uint8Array(c.width * c.height);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3]!;
    return out;
  }

  end(label: string): void {
    this.flush();
    this.edit.commit(label);
  }

  cancel(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.edit.cancel();
  }
}

function maskMode(color: string): StrokeMode {
  const g = ctx2d(createCanvas(1, 1), true);
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
  const lum = (0.299 * r! + 0.587 * gr! + 0.114 * b!) / 255;
  return lum >= 0.5 ? { kind: 'color', color: '#fff' } : { kind: 'erase' };
}
