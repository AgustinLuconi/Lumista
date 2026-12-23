// Base para las herramientas de pincel: trazo, cursor redondo, tamaño con [ y ].
import { paintTarget, type Target } from '@/core/pixel-edit';
import { Stroke, type StrokeMode } from '@/core/stroke';
import { clamp } from '@/core/util';
import { view } from '@/core/view';
import { drawBrushCursor, redrawOverlay } from './overlay';
import { setBrush, useTools, type BrushId } from './state';
import type { ToolController, ToolPoint } from './types';

export const MAX_BRUSH = 2000;

export interface BrushToolOptions {
  id: BrushId;
  label: string;
  allowMask?: boolean;
  /** Antes de pintar. Devolver null corta el trazo (por ejemplo, Alt para elegir el origen). */
  begin(p: ToolPoint, target: Target): StrokeMode | null;
  /** Se llama antes de buscar la capa. Devolver true si ya se resolvió (elegir color u origen con Alt). */
  intercept?(p: ToolPoint): boolean;
  /** Al soltar. Por defecto guarda el trazo. */
  finish?(s: Stroke, p: ToolPoint): void;
  /** Dibujo extra (la cruz del origen al clonar). */
  extra?(g: CanvasRenderingContext2D, at: ToolPoint | null, painting: boolean): void;
}

/** Último punto de un trazo terminado: Shift + clic une con una recta. */
export function createBrushTool(o: BrushToolOptions): ToolController {
  let stroke: Stroke | null = null;
  let at: ToolPoint | null = null;
  let prev: { x: number; y: number } | null = null;

  const settings = () => useTools.getState().brushes[o.id];
  const c: ToolController = {
    deactivate() {
      c.cancel!();
      at = null;
      prev = null;
    },
    down(p) {
      at = p;
      if (o.intercept?.(p)) return redrawOverlay();
      const t = paintTarget({ allowMask: o.allowMask ?? true });
      if (!t) return;
      const mode = o.begin(p, t);
      if (!mode) return;
      stroke = new Stroke(t, settings(), mode);
      if (p.shift && prev) stroke.to(prev.x, prev.y, p.pressure);
      stroke.to(p.x, p.y, p.pressure);
      redrawOverlay();
    },
    move(p) {
      at = p;
      stroke?.to(p.x, p.y, p.pressure);
      redrawOverlay();
    },
    up(p) {
      const s = stroke;
      stroke = null;
      if (p.touch) at = null;
      if (!s) return redrawOverlay();
      prev = { x: p.x, y: p.y };
      if (o.finish) o.finish(s, p);
      else s.end(o.label);
      redrawOverlay();
    },
    cancel() {
      stroke?.cancel();
      stroke = null;
      redrawOverlay();
    },
    hover(p) {
      at = p;
      redrawOverlay();
    },
    cursor: () => 'none',
    draw(g) {
      if (at) drawBrushCursor(g, at.sx, at.sy, settings().size * view.state.z);
      o.extra?.(g, at, stroke !== null);
    },
    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      const s = settings();
      if (e.key === '[' || e.key === ']') {
        const d = Math.max(1, Math.round(s.size * 0.12)) * (e.key === '[' ? -1 : 1);
        setBrush(o.id, { size: clamp(Math.round(s.size + d), 1, MAX_BRUSH) });
      } else if (e.key === '{' || e.key === '}')
        setBrush(o.id, { hardness: clamp(s.hardness + (e.key === '{' ? -0.1 : 0.1), 0, 1) });
      else if (/^[0-9]$/.test(e.key)) setBrush(o.id, { opacity: e.key === '0' ? 1 : Number(e.key) / 10 });
      else return false;
      redrawOverlay();
      return true;
    },
  };
  return c;
}
