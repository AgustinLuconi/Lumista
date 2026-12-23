// Lectura de los píxeles de origen: de la capa activa o de todas, siempre como estaban antes del trazo.
import { renderRegion } from '@/core/compose';
import { editor } from '@/core/editor';
import { intersect, isEmpty, rect, roundOut } from '@/core/rect';
import * as tree from '@/core/tree';
import type { Rect } from '@/core/types';
import { createCanvas, ctx2d } from '@/core/util';

/** Igual que los mosaicos de Stroke: cada uno se guarda antes de que el trazo lo toque. */
const TILE = 256;

/** Zona de la imagen ahora: la capa sola (sin máscara ni opacidad) o lo que se ve. */
export function readSource(r: Rect, all: boolean): HTMLCanvasElement {
  const { doc } = editor;
  const act = editor.active();
  if (!all)
    return renderRegion(
      act ? [{ ...act, visible: true, opacity: 1, blend: 'source-over', clip: false, mask: null }] : [],
      r,
    );
  // Los ajustes de arriba se saltean: ya se aplican sobre lo que se pinta y si no contarían dos veces.
  const order = [...tree.walk(doc.layers)];
  const mine = order.findIndex((l) => l.id === act?.id);
  const skip = new Set(order.filter((l, i) => l.type === 'adjust' && i > mine).map((l) => l.id));
  return renderRegion(doc.layers, r, { skip });
}

/** Guarda mosaicos a medida que hacen falta, para que el trazo nunca lea lo que él mismo pintó. */
export class Frozen {
  private tiles = new Map<string, HTMLCanvasElement>();
  constructor(private all: boolean) {}

  private tile(x: number, y: number): HTMLCanvasElement {
    const k = `${x},${y}`;
    let c = this.tiles.get(k);
    if (!c) this.tiles.set(k, (c = readSource(rect(x, y, TILE, TILE), this.all)));
    return c;
  }

  /** Llamar con la zona que se va a pintar, antes de pintarla. */
  keep(r: Rect): void {
    this.each(r, () => undefined);
  }

  read(r: Rect): HTMLCanvasElement {
    const out = createCanvas(r.w, r.h);
    const g = ctx2d(out, true);
    this.each(intersect(r, editor.docRect), (c, x, y) => g.drawImage(c, x - r.x, y - r.y));
    return out;
  }

  private each(r: Rect, fn: (c: HTMLCanvasElement, x: number, y: number) => void): void {
    if (isEmpty(r)) return;
    const T = roundOut(r, TILE);
    for (let y = T.y; y < T.y + T.h; y += TILE)
      for (let x = T.x; x < T.x + T.w; x += TILE) fn(this.tile(x, y), x, y);
  }
}
