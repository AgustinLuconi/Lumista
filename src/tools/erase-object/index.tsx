// Borrar objetos o personas: se pinta encima (o se los rodea) y la IA rellena con lo que habría detrás.
import { editor, onSettle, onUndoPending, useEditor } from '@/core/editor';
import { uiActions } from '@/core/store';
import { clamp, createCanvas, ctx2d } from '@/core/util';
import { view } from '@/core/view';
import { services } from '@/services';
import { MAX_BRUSH } from '../brush-tool';
import { BrushSliders, Chip, OptButton, Sep } from '../options';
import { drawBrushCursor, redrawOverlay } from '../overlay';
import { setBrush, useTools } from '../state';
import type { ToolController, ToolDef, ToolPoint } from '../types';
import { eraseMarked, useErase } from './erase';
import { marks, useMarks } from './marks';

const TINT = 'rgb(255,45,75)';
const SEEN = 'lumista-borrar-objeto';
let painting = false;
let at: ToolPoint | null = null;
let tint: HTMLCanvasElement | null = null;

const size = () => useTools.getState().brushes['erase-object'].size;

const discard = (): boolean => {
  const had = useMarks.getState().count > 0;
  painting = false;
  marks.clear();
  if (had) redrawOverlay();
  return had;
};

/** La primera vez explica qué hacer y avisa de la descarga. */
function welcome(): void {
  let seen = false;
  try {
    seen = localStorage.getItem(SEEN) !== null;
    localStorage.setItem(SEEN, '1');
  } catch {
    // Sin almacenamiento: se avisa cada vez que se abre la app.
  }
  if (seen || services.ai.isInpaintReady()) return;
  const mb = Math.round(services.ai.inpaintDownload / 1e6);
  uiActions.toast(
    `Pintá sobre lo que quieras borrar. La primera vez se descarga la IA (unos ${mb} MB); después anda sin conexión.`,
  );
}

const controller: ToolController = {
  activate: welcome,
  deactivate() {
    discard();
    at = null;
  },
  down(p) {
    at = p;
    painting = true;
    const { width, height } = editor.doc;
    marks.begin(width, height, size(), p.x, p.y);
    redrawOverlay();
  },
  move(p) {
    at = p;
    if (painting) marks.to(p.x, p.y);
    redrawOverlay();
  },
  up(p) {
    if (p.touch) at = null;
    if (painting) {
      painting = false;
      marks.end();
      if (!marks.bounds())
        marks.undo(); // quedó entera fuera de la foto
      else if (useErase.getState().auto) void eraseMarked();
    }
    redrawOverlay();
  },
  // Entró un segundo dedo para hacer zoom: se saca solo el trazo que recién empezaba.
  cancel() {
    if (painting) marks.undo();
    painting = false;
    at = null;
    redrawOverlay();
  },
  hover(p) {
    at = p;
    redrawOverlay();
  },
  cursor: () => 'none',
  draw(g) {
    const m = marks.canvas;
    if (m) {
      if (tint?.width !== m.width || tint.height !== m.height) tint = createCanvas(m.width, m.height);
      const t = ctx2d(tint);
      t.globalCompositeOperation = 'copy';
      t.drawImage(m, 0, 0);
      t.globalCompositeOperation = 'source-in';
      t.fillStyle = TINT;
      t.fillRect(0, 0, m.width, m.height);
      const { width, height } = editor.doc;
      const { z, tx, ty } = view.state;
      g.save();
      g.globalAlpha = 0.5;
      g.drawImage(tint, tx, ty, width * z, height * z);
      g.restore();
    }
    if (at) drawBrushCursor(g, at.sx, at.sy, size() * view.state.z);
  },
  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === '[' || e.key === ']') {
      const s = size();
      const d = Math.max(1, Math.round(s * 0.12)) * (e.key === '[' ? -1 : 1);
      setBrush('erase-object', { size: clamp(s + d, 1, MAX_BRUSH) });
      redrawOverlay();
    } else if (e.key === 'Enter' && useMarks.getState().count) void eraseMarked();
    else if (e.key === 'Escape') return discard();
    else return false;
    return true;
  },
};

// Otra acción empieza: la marca se descarta. Deshacer saca de a un trazo.
onSettle(() => void discard());
onUndoPending(() => {
  if (!useMarks.getState().count) return false;
  marks.undo();
  redrawOverlay();
  return true;
});

function Options() {
  const { count } = useMarks();
  const o = useErase();
  const sel = useEditor((s) => s.sel);
  const toggle = (k: 'auto' | 'allLayers' | 'newLayer') => () => useErase.setState({ [k]: !o[k] });
  return (
    <>
      <OptButton icon="magic" primary disabled={!count} onClick={() => void eraseMarked()}>
        Borrar
      </OptButton>
      <OptButton icon="close" disabled={!count} onClick={() => void discard()}>
        Limpiar marca
      </OptButton>
      {sel && (
        <OptButton
          icon="cutout"
          onClick={() => {
            marks.addSelection(sel);
            redrawOverlay();
            if (o.auto) void eraseMarked();
          }}
        >
          Usar selección
        </OptButton>
      )}
      <Sep />
      <BrushSliders id="erase-object" fields={['size']} />
      <Sep />
      <Chip on={o.auto} onClick={toggle('auto')} label="Borrar apenas soltás">
        Al soltar
      </Chip>
      <Chip on={o.allLayers} onClick={toggle('allLayers')} label="Mirar todas las capas">
        Todas las capas
      </Chip>
      <Chip on={o.newLayer} onClick={toggle('newLayer')} label="Dejar el relleno en una capa nueva">
        En capa nueva
      </Chip>
    </>
  );
}

export const tool: ToolDef = {
  id: 'erase-object',
  label: 'Borrar objeto',
  icon: 'magic',
  key: 'k',
  controller,
  Options,
};
