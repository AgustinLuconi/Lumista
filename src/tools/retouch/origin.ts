// Elegir el origen y pintar desde ahí: lo comparten Clonar y el Corrector "con origen".
// En el celular no hay tecla Alt: el botón "Elegir origen" (o el primer toque) hace que el próximo toque lo elija.
import { editor } from '@/core/editor';
import { rect } from '@/core/rect';
import { uiActions } from '@/core/store';
import type { StrokeMode } from '@/core/stroke';
import { view } from '@/core/view';
import { createBrushTool, type BrushToolOptions } from '../brush-tool';
import { redrawOverlay, twoTone } from '../overlay';
import { useTools } from '../state';
import type { ToolController, ToolPoint } from '../types';
import { Frozen } from './source';
import { useRetouch, type SourceTool } from './state';

export interface Shift {
  dx: number;
  dy: number;
}

export const originOf = (id: SourceTool) => {
  const o = useRetouch.getState().origin[id];
  return o && editor.state.doc?.id === o.docId ? o : null;
};

function drawCross(g: CanvasRenderingContext2D, x: number, y: number, diameter: number): void {
  twoTone(g, () => {
    for (const [a, b] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      g.moveTo(x + a * 3, y + b * 3);
      g.lineTo(x + a * 12, y + b * 12);
    }
  });
  if (diameter > 30) {
    g.globalAlpha = 0.55;
    twoTone(g, () => g.arc(x, y, diameter / 2, 0, Math.PI * 2), 1);
    g.globalAlpha = 1;
  }
}

/** Avisa y devuelve true si se está editando una máscara: el retoque trabaja sobre la imagen. */
export function imageOnly(): boolean {
  if (!editor.state.editMask || !editor.active()?.mask) return false;
  uiActions.toast('Estás editando la máscara: tocá la imagen de la capa para retocarla', 'err');
  return true;
}

export interface OriginTool extends ToolController {
  /** Corrimiento del último trazo: del lugar pintado al origen. */
  readonly shift: Shift | null;
}

export function createOriginTool(
  id: SourceTool,
  options: Omit<BrushToolOptions, 'id' | 'begin' | 'intercept' | 'extra'> & {
    /** false: por ahora la herramienta no usa origen (corrector automático). */
    enabled(): boolean;
    /** Trazo sin origen. */
    plain(): StrokeMode | null;
  },
): OriginTool {
  let shift: Shift | null = null;
  let from: object | null = null;
  let picking: ToolPoint | null = null;
  let over: ToolPoint | null = null;

  const waiting = () => options.enabled() && (useRetouch.getState().arming === id || !originOf(id));

  const base = createBrushTool({
    ...options,
    id,
    allowMask: false,
    intercept: imageOnly,
    begin(p) {
      if (!options.enabled()) return options.plain();
      const o = originOf(id);
      if (!o) return null;
      const { aligned, allLayers } = useRetouch.getState();
      // Alineado: el origen acompaña al pincel de un trazo al otro. Si no, cada trazo vuelve a empezar en él.
      if (!shift || from !== o || !aligned[id])
        shift = { dx: Math.round(o.x - p.x), dy: Math.round(o.y - p.y) };
      from = o;
      const { dx, dy } = shift;
      const src = new Frozen(allLayers[id]);
      return {
        kind: 'fill',
        fill(r) {
          src.keep(r);
          return src.read(rect(r.x + dx, r.y + dy, r.w, r.h));
        },
      };
    },
    extra(g, at, painting) {
      const o = options.enabled() && originOf(id);
      if (!o) return;
      const follow = at && shift && from === o && (painting || useRetouch.getState().aligned[id]);
      const [x, y] = follow ? view.toScreen(at.x + shift!.dx, at.y + shift!.dy) : view.toScreen(o.x, o.y);
      drawCross(g, x, y, painting ? useTools.getState().brushes[id].size * view.state.z : 0);
    },
  });

  return {
    ...base,
    get shift() {
      return shift;
    },
    activate() {
      if (waiting()) hint();
    },
    deactivate() {
      base.deactivate!();
      picking = over = null;
      if (useRetouch.getState().arming) useRetouch.setState({ arming: null });
    },
    down(p) {
      over = p;
      if (options.enabled() && (waiting() || p.alt)) {
        // Se confirma al soltar: así se puede ajustar arrastrando, y un segundo dedo (zoom) lo cancela.
        picking = p;
        redrawOverlay();
      } else base.down!(p);
    },
    move(p) {
      over = p;
      if (picking) {
        picking = p;
        redrawOverlay();
      } else base.move!(p);
    },
    up(p) {
      if (!picking) return base.up!(p);
      picking = null;
      over = p.touch ? null : p;
      const { width, height, id: docId } = editor.doc;
      if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) {
        uiActions.toast('Elegí el origen adentro de la imagen', 'err');
        return redrawOverlay();
      }
      shift = null;
      useRetouch.setState((s) => ({
        arming: null,
        origin: { ...s.origin, [id]: { x: p.x, y: p.y, docId } },
      }));
      uiActions.toast('Origen elegido: ahora pintá donde quieras copiarlo');
      redrawOverlay();
    },
    cancel() {
      picking = null;
      base.cancel!();
    },
    hover(p) {
      over = p;
      base.hover!(p);
    },
    draw(g) {
      const p = picking ?? over;
      if (picking || waiting()) {
        if (p) drawCross(g, p.sx, p.sy, 0);
      } else base.draw!(g);
    },
  };
}

export const hint = () => uiActions.toast('Tocá la parte de la foto que querés copiar');
