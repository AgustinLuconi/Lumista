// Edición de píxeles con deshacer. Guarda copia de los mosaicos que se tocan, agranda la capa si hace falta
// y deja un solo paso en el historial. Es la única forma de cambiar los píxeles de una capa o máscara existente.
import { Bitmap } from './bitmap';
import { damage, editor, useEditor, type Snapshot } from './editor';
import { contains, intersect, isEmpty, rect, roundOut, union } from './rect';
import { selectionCanvas } from './selection';
import { uiActions } from './store';
import * as tree from './tree';
import type { Layer, LayerMask, RasterLayer, Rect } from './types';
import { createCanvas, ctx2d } from './util';

const TILE = 256;

/** La capa de imagen editable más cercana hacia abajo; si no hay, la primera que se pueda. */
export function imageBelow(layers: readonly Layer[], id: string | null): Layer | null {
  const flat = [...tree.walk(layers)];
  const i = flat.findIndex((l) => l.id === id);
  const ok = (l: Layer) => l.type === 'raster' && l.visible && !l.locked;
  return flat.slice(0, Math.max(0, i)).reverse().find(ok) ?? flat.find(ok) ?? null;
}

export interface Target {
  layer: Layer;
  isMask: boolean;
}

/** Dónde se pintaría ahora. Si no se puede, avisa por qué y devuelve null. */
export function paintTarget(opts: { allowMask?: boolean } = {}): Target | null {
  let l = editor.active();
  const { allowMask = true } = opts;
  // Con un ajuste elegido casi siempre se quiere seguir con la foto: se pasa a la imagen de abajo.
  // Para pintar dónde se aplica el ajuste hay que elegir su máscara.
  if (l?.type === 'adjust' && !(allowMask && editor.state.editMask && l.mask)) {
    const image = imageBelow(editor.doc.layers, l.id);
    if (image) {
      l = image;
      useEditor.setState({ activeId: image.id, editMask: false });
      uiActions.toast(`Ahora editás la capa “${image.name}”`);
    }
  }
  if (!l) {
    uiActions.toast('Elegí una capa para editar', 'err');
    return null;
  }
  if (l.locked) {
    uiActions.toast('La capa está bloqueada', 'err');
    return null;
  }
  if (!l.visible) {
    uiActions.toast('La capa está oculta: mostrala para editarla', 'err');
    return null;
  }
  if (allowMask && l.mask && editor.state.editMask) return { layer: l, isMask: true };
  if (l.type === 'raster') return { layer: l, isMask: false };
  uiActions.toast(
    l.type === 'text'
      ? 'Es una capa de texto: convertila en imagen o elegí otra capa'
      : l.type === 'group'
        ? 'Es un grupo: elegí una capa de adentro'
        : 'Esta herramienta necesita una capa de imagen',
    'err',
  );
  return null;
}

interface Tile {
  r: Rect;
  before: HTMLCanvasElement;
}

export class PixelEdit {
  private tiles = new Map<string, Tile>();
  private start: Snapshot;
  private original: Bitmap;
  private dirty: Rect | null = null;
  readonly isMask: boolean;
  readonly layerId: string;
  /** Zona editable: el documento, o lo que la capa ya ocupaba si se sale de él. */
  readonly limit: Rect;

  constructor(t: Target) {
    this.isMask = t.isMask;
    this.layerId = t.layer.id;
    this.start = editor.snapshot();
    const p = this.part();
    this.original = p.bmp;
    this.limit = editor.docRect;
  }

  private part(): RasterLayer | LayerMask {
    const l = tree.find(editor.doc.layers, this.layerId)!;
    return this.isMask ? l.mask! : (l as RasterLayer);
  }

  /** Contexto de dibujo de la capa, ya trasladado: se usan coordenadas del documento. */
  get ctx(): CanvasRenderingContext2D {
    const p = this.part();
    p.bmp.ctx.setTransform(1, 0, 0, 1, -p.x, -p.y);
    return p.bmp.ctx;
  }

  private grow(r: Rect): void {
    const p = this.part();
    const have = rect(p.x, p.y, p.bmp.w, p.bmp.h);
    if (contains(have, r)) return;
    // Crece de a bloques grandes para no copiar en cada toque.
    const want = intersect(roundOut(r, 512), this.limit);
    const outside = this.isMask ? (p as LayerMask).outside : 0;
    const blank = !this.isMask && have.w === 1 && have.h === 1;
    const n = blank || (this.isMask && have.w === 1 && have.h === 1) ? want : roundOut(union(have, want));
    const bmp = new Bitmap([n.w, n.h]);
    if (outside) {
      bmp.ctx.fillStyle = '#fff';
      bmp.ctx.fillRect(0, 0, n.w, n.h);
      bmp.ctx.clearRect(p.x - n.x, p.y - n.y, p.bmp.w, p.bmp.h);
    }
    bmp.ctx.drawImage(p.bmp.canvas, p.x - n.x, p.y - n.y);
    const next = { bmp, x: n.x, y: n.y };
    editor.apply(
      {
        doc: {
          ...editor.doc,
          layers: tree.replace(editor.doc.layers, this.layerId, (l) =>
            this.isMask ? { ...l, mask: { ...l.mask!, ...next } } : ({ ...l, ...next } as Layer),
          ),
        },
      },
      rect(0, 0, 0, 0),
    );
  }

  /** Avisar ANTES de dibujar en una zona (coordenadas del documento). Devuelve la zona editable. */
  touch(area: Rect): Rect {
    const r = intersect(roundOut(area), this.limit);
    if (isEmpty(r)) return r;
    this.grow(r);
    const p = this.part();
    const T = roundOut(r, TILE);
    for (let y = T.y; y < T.y + T.h; y += TILE)
      for (let x = T.x; x < T.x + T.w; x += TILE) {
        const k = `${x},${y}`;
        if (this.tiles.has(k)) continue;
        const before = createCanvas(TILE, TILE);
        ctx2d(before, true).drawImage(p.bmp.canvas, p.x - x, p.y - y);
        this.tiles.set(k, { r: rect(x, y, TILE, TILE), before });
      }
    this.dirty = union(this.dirty, r);
    return r;
  }

  /** Vuelve una zona ya tocada a como estaba al empezar. */
  restore(r: Rect): void {
    const g = this.ctx;
    this.eachTile(r, (t, i) => {
      g.clearRect(i.x, i.y, i.w, i.h);
      g.drawImage(t.before, i.x - t.r.x, i.y - t.r.y, i.w, i.h, i.x, i.y, i.w, i.h);
    });
  }

  /** Copia de cómo estaba la zona al empezar (la zona tiene que estar tocada). */
  before(r: Rect): HTMLCanvasElement {
    const c = createCanvas(r.w, r.h);
    const g = ctx2d(c, true);
    this.eachTile(r, (t, i) =>
      g.drawImage(t.before, i.x - t.r.x, i.y - t.r.y, i.w, i.h, i.x - r.x, i.y - r.y, i.w, i.h),
    );
    return c;
  }

  private eachTile(r: Rect, fn: (t: Tile, i: Rect) => void): void {
    const T = roundOut(r, TILE);
    for (let y = T.y; y < T.y + T.h; y += TILE)
      for (let x = T.x; x < T.x + T.w; x += TILE) {
        const t = this.tiles.get(`${x},${y}`);
        const i = t && intersect(r, t.r);
        if (t && i && !isEmpty(i)) fn(t, i);
      }
  }

  /** Avisar DESPUÉS de dibujar, para refrescar la vista. */
  changed(r: Rect): void {
    const p = this.part();
    p.bmp.touch(rect(r.x - p.x, r.y - p.y, r.w, r.h));
    damage(r);
  }

  /**
   * Reemplaza una zona por `content` (canvas del tamaño de r), respetando la selección.
   * Sirve para rellenos, filtros y resultados de IA.
   */
  put(
    area: Rect,
    content: CanvasImageSource,
    opts: { op?: GlobalCompositeOperation; alpha?: number } = {},
  ): void {
    const r = this.touch(area);
    if (isEmpty(r)) return;
    const { sel } = editor.state;
    const { op = 'copy', alpha = 1 } = opts;
    const c = createCanvas(r.w, r.h);
    const cg = ctx2d(c, true);
    cg.drawImage(content, area.x - r.x, area.y - r.y);
    if (sel) {
      cg.globalCompositeOperation = 'destination-in';
      cg.drawImage(selectionCanvas(sel, r), 0, 0);
    }
    const g = this.ctx;
    g.save();
    g.beginPath();
    g.rect(r.x, r.y, r.w, r.h);
    g.clip();
    if (op === 'copy') {
      // Reemplazar = sacar lo que había (solo donde se selecciona) y sumar lo nuevo.
      if (sel) {
        g.globalCompositeOperation = 'destination-out';
        g.drawImage(selectionCanvas(sel, r), r.x, r.y);
      } else g.clearRect(r.x, r.y, r.w, r.h);
      g.globalCompositeOperation = 'lighter';
    } else g.globalCompositeOperation = op;
    g.globalAlpha = alpha;
    g.drawImage(c, r.x, r.y);
    g.restore();
    this.changed(r);
  }

  get touched(): boolean {
    return this.tiles.size > 0;
  }

  commit(label: string): void {
    if (!this.dirty) return;
    const p = this.part();
    if (p.bmp !== this.original) {
      // La capa creció: el paso guarda el bitmap anterior entero.
      this.finish();
      editor.commit(label, {}, { before: this.start });
      return;
    }
    const tiles = [...this.tiles.values()].map((t) => {
      const after = createCanvas(TILE, TILE);
      ctx2d(after, true).drawImage(p.bmp.canvas, p.x - t.r.x, p.y - t.r.y);
      return { ...t, after };
    });
    const { bmp, x, y } = p;
    const area = this.dirty;
    const paint = (k: 'before' | 'after') => () => {
      const g = bmp.ctx;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      for (const t of tiles) {
        g.clearRect(t.r.x - x, t.r.y - y, TILE, TILE);
        g.drawImage(t[k], t.r.x - x, t.r.y - y);
      }
      bmp.touch(rect(area.x - x - TILE, area.y - y - TILE, area.w + 2 * TILE, area.h + 2 * TILE));
    };
    this.finish();
    editor.commitPixels(
      label,
      { undo: paint('before'), redo: paint('after') },
      tiles.length * TILE * TILE * 8,
    );
  }

  cancel(): void {
    if (!this.dirty) return;
    const p = this.part();
    if (p.bmp !== this.original) editor.apply(this.start);
    else {
      this.restore(this.dirty);
      this.changed(this.dirty);
    }
    this.finish();
    damage(this.dirty);
  }

  private finish(): void {
    const p = this.part();
    p.bmp.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.tiles.clear();
  }
}
