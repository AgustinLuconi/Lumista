import { create } from 'zustand';
import { editor } from '@/core/editor';
import { antialias, floodMask } from '@/core/flood';
import { rect } from '@/core/rect';
import { combine, fromMask, fromPath, type SelectMode, type Selection } from '@/core/selection';
import { uiActions } from '@/core/store';
import { nextFrame } from '@/core/util';
import { view } from '@/core/view';
import { redrawOverlay, twoTone } from '../overlay';
import { docPixels, dropDocPixels } from '../sample';
import type { ToolController, ToolPoint } from '../types';

export type Shape = 'rect' | 'ellipse' | 'lasso' | 'wand';
interface SelectState {
  shape: Shape;
  mode: SelectMode;
  /** 0..255 */
  tolerance: number;
  contiguous: boolean;
  /** La varita mira todas las capas o solo la activa. */
  allLayers: boolean;
}
export const useSelect = create<SelectState>(() => ({
  shape: 'rect',
  mode: 'new',
  tolerance: 32,
  contiguous: true,
  allLayers: true,
}));

const NAMES: Record<Shape, string> = {
  rect: 'Selección rectangular',
  ellipse: 'Selección elíptica',
  lasso: 'Lazo',
  wand: 'Varita mágica',
};

/** Shift suma, Alt resta, los dos juntos intersecan (como en Photoshop). */
const modeFor = (p: ToolPoint): SelectMode => {
  if (p.shift && p.alt) return 'intersect';
  if (p.shift) return 'add';
  if (p.alt) return 'subtract';
  return useSelect.getState().mode;
};

let start: ToolPoint | null = null;
let now: ToolPoint | null = null;
let points: [number, number][] = [];
let mode: SelectMode = 'new';

const box = () => {
  const x = Math.round(Math.min(start!.x, now!.x));
  const y = Math.round(Math.min(start!.y, now!.y));
  return rect(x, y, Math.round(Math.max(start!.x, now!.x)) - x, Math.round(Math.max(start!.y, now!.y)) - y);
};

function shapeSelection(shape: Shape): Selection | null {
  const { width: w, height: h } = editor.doc;
  if (shape === 'lasso') {
    if (points.length < 3) return null;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return fromPath(w, h, rect(x, y, Math.max(...xs) - x, Math.max(...ys) - y), (g) => {
      g.beginPath();
      points.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
      g.fill();
    });
  }
  const r = box();
  if (r.w < 1 || r.h < 1) return null;
  return fromPath(w, h, r, (g) => {
    if (shape === 'rect') return g.fillRect(r.x, r.y, r.w, r.h);
    g.beginPath();
    g.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
    g.fill();
  });
}

async function wand(p: ToolPoint): Promise<void> {
  const { tolerance, contiguous, allLayers } = useSelect.getState();
  const { doc, active } = { doc: editor.doc, active: editor.active() };
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return;
  const busy = doc.width * doc.height > 4e6 ? uiActions.busy('Buscando colores parecidos…') : null;
  try {
    if (busy) await nextFrame().then(nextFrame);
    const px = docPixels(doc, allLayers ? null : active);
    const m = floodMask(px.data, doc.width, doc.height, x, y, tolerance, contiguous);
    const next = fromMask(antialias(m, doc.width, doc.height), doc.width, doc.height);
    editor.setSelection(combine(editor.state.sel, next, mode), NAMES.wand);
  } finally {
    busy?.done();
  }
}

export const controller: ToolController = {
  deactivate() {
    this.cancel!();
    dropDocPixels();
  },
  down(p) {
    start = now = p;
    mode = modeFor(p);
    points = [[p.x, p.y]];
  },
  move(p) {
    if (!start) return;
    now = p;
    const { shape } = useSelect.getState();
    if (shape === 'lasso') {
      const l = points[points.length - 1]!;
      if (Math.hypot(p.x - l[0], p.y - l[1]) * view.state.z >= 1.5) points.push([p.x, p.y]);
    } else if (p.shift && !start.shift && (shape === 'rect' || shape === 'ellipse')) {
      // Shift apretado durante el arrastre: cuadrado o círculo.
      const n = Math.max(Math.abs(p.x - start.x), Math.abs(p.y - start.y));
      now = { ...p, x: start.x + Math.sign(p.x - start.x) * n, y: start.y + Math.sign(p.y - start.y) * n };
    }
    redrawOverlay();
  },
  up(p) {
    if (!start) return;
    const s = start;
    const { shape } = useSelect.getState();
    const tap = Math.hypot(p.sx - s.sx, p.sy - s.sy) < 4;
    if (shape === 'wand') void wand(s);
    else if (tap) {
      // Un toque afuera deselecciona.
      if (mode === 'new' && editor.state.sel) editor.setSelection(null, 'Deseleccionar');
    } else editor.setSelection(combine(editor.state.sel, shapeSelection(shape), mode), NAMES[shape]);
    start = now = null;
    points = [];
    redrawOverlay();
  },
  cancel() {
    start = now = null;
    points = [];
    redrawOverlay();
  },
  cursor: () => 'crosshair',
  draw(g) {
    if (!start || !now) return;
    const { shape } = useSelect.getState();
    if (shape === 'wand') return;
    twoTone(g, () => {
      if (shape === 'lasso')
        points.forEach((q, i) => {
          const [x, y] = view.toScreen(...q);
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        });
      else {
        const r = box();
        const [x, y] = view.toScreen(r.x, r.y);
        const w = r.w * view.state.z;
        const h = r.h * view.state.z;
        if (shape === 'rect') g.rect(x, y, w, h);
        else g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      }
    });
    if (shape !== 'lasso') {
      const r = box();
      const t = `${r.w} × ${r.h}`;
      const [x, y] = view.toScreen(r.x + r.w / 2, r.y);
      g.font = '600 12px system-ui';
      const w = g.measureText(t).width + 14;
      const top = Math.max(4, y - 28);
      g.fillStyle = 'rgba(0,0,0,.75)';
      g.beginPath();
      g.roundRect(x - w / 2, top, w, 22, 6);
      g.fill();
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(t, x, top + 11.5);
    }
  },
};
