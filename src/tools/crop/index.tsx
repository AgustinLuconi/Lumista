// Recortar y enderezar. Lo recortado de las capas no se pierde: queda fuera del lienzo.
import { create } from 'zustand';
import { damage, editor, onUndoPending, useEditor } from '@/core/editor';
import { around, rotation } from '@/core/rect';
import type { Matrix, Rect } from '@/core/types';
import { view } from '@/core/view';
import { Chip, OptButton, OptSlider, Sep } from '../options';
import { redrawOverlay, twoTone } from '../overlay';
import { useTools } from '../state';
import type { ToolDef, ToolPoint } from '../types';
import { dragCrop, fitRatio, straightenRect, type CropHandle } from './geometry';

const RATIOS: [string, number | null][] = [
  ['Libre', null],
  ['1:1', 1],
  ['4:5', 4 / 5],
  ['3:4', 3 / 4],
  ['4:3', 4 / 3],
  ['2:3', 2 / 3],
  ['3:2', 3 / 2],
  ['9:16', 9 / 16],
  ['16:9', 16 / 9],
];

interface CropState {
  r: Rect | null;
  ratio: string;
  /** Grados. */
  angle: number;
}
const useCrop = create<CropState>(() => ({ r: null, ratio: 'Libre', angle: 0 }));
const rad = () => (useCrop.getState().angle * Math.PI) / 180;
const ratioOf = (id: string) => RATIOS.find((x) => x[0] === id)?.[1] ?? null;

function preview(): void {
  const { angle } = useCrop.getState();
  const d = editor.docRect;
  const m: Matrix = around(d.w / 2, d.h / 2, rotation(rad()));
  useEditor.setState({ preview: angle ? new Map(editor.doc.layers.map((l) => [l.id, m])) : null });
  damage();
  redrawOverlay();
}

const reset = () => {
  useCrop.setState({ r: editor.hasDoc ? editor.docRect : null, angle: 0, ratio: 'Libre' });
  if (editor.state.preview) {
    useEditor.setState({ preview: null });
    damage();
  }
  redrawOverlay();
};

const isPending = () => {
  const { r, angle } = useCrop.getState();
  const d = editor.hasDoc ? editor.docRect : null;
  return (
    !!r &&
    !!d &&
    useTools.getState().tool === 'crop' &&
    (angle !== 0 || r.x !== 0 || r.y !== 0 || r.w !== d.w || r.h !== d.h)
  );
};

function confirm(): void {
  const { r } = useCrop.getState();
  if (!r || !isPending()) return;
  const a = rad();
  const { width: w, height: h } = editor.doc;
  useEditor.setState({ preview: null });
  useCrop.setState({ r: null, angle: 0 });
  if (!a) editor.crop(r);
  else {
    // La foto giró alrededor del centro del documento; el recorte se expresa en la foto sin girar.
    const cx = r.x + r.w / 2 - w / 2;
    const cy = r.y + r.h / 2 - h / 2;
    const c = Math.cos(-a);
    const s = Math.sin(-a);
    const x = w / 2 + cx * c - cy * s;
    const y = h / 2 + cx * s + cy * c;
    editor.crop({ x: x - r.w / 2, y: y - r.h / 2, w: r.w, h: r.h }, -a);
  }
  reset();
}

onUndoPending(() => {
  if (!isPending()) return false;
  reset();
  return true;
});
// Con el documento cambiado por otro lado (deshacer, girar), el recorte vuelve a empezar.
useEditor.subscribe((s, p) => {
  if (
    useTools.getState().tool === 'crop' &&
    (s.doc?.width !== p.doc?.width || s.doc?.height !== p.doc?.height)
  )
    reset();
});

let drag: { k: CropHandle; at: ToolPoint; r: Rect } | null = null;

function hit(p: ToolPoint): CropHandle | null {
  const { r } = useCrop.getState();
  if (!r) return null;
  const [x0, y0] = view.toScreen(r.x, r.y);
  const [x1, y1] = view.toScreen(r.x + r.w, r.y + r.h);
  const R = p.touch ? 26 : 12;
  const near = (a: number, b: number) => Math.abs(a - b) <= R;
  const inX = p.sx > x0 - R && p.sx < x1 + R;
  const inY = p.sy > y0 - R && p.sy < y1 + R;
  if (!inX || !inY) return null;
  // En recortes chicos gana la mitad más cercana, para que siempre se pueda agarrar cada lado.
  const v = near(p.sy, y0) && p.sy < (y0 + y1) / 2 ? 'n' : near(p.sy, y1) ? 's' : '';
  const h = near(p.sx, x0) && p.sx < (x0 + x1) / 2 ? 'w' : near(p.sx, x1) ? 'e' : '';
  return (v + h || 'move') as CropHandle;
}

function setRatio(id: string): void {
  const k = ratioOf(id);
  const { angle } = useCrop.getState();
  const d = editor.docRect;
  const full = angle ? straightenRect(d.w, d.h, rad()) : d;
  useCrop.setState((s) => ({ ratio: id, r: k ? fitRatio(full, k) : s.r }));
  redrawOverlay();
}

function setAngle(angle: number): void {
  const a = Math.abs(angle) < 0.3 ? 0 : Math.round(angle * 10) / 10;
  const d = editor.docRect;
  const k = ratioOf(useCrop.getState().ratio);
  const full = straightenRect(d.w, d.h, (a * Math.PI) / 180);
  useCrop.setState({ angle: a, r: k ? fitRatio(full, k) : full });
  preview();
}

function Options() {
  const { r, ratio, angle } = useCrop();
  const doc = useEditor((s) => s.doc);
  const pending = !!r && !!doc && (angle !== 0 || r.w !== doc.width || r.h !== doc.height);
  return (
    <>
      <OptButton icon="check" primary disabled={!pending} onClick={confirm}>
        Recortar
      </OptButton>
      <OptButton icon="close" disabled={!pending} onClick={reset}>
        Cancelar
      </OptButton>
      <Sep />
      <OptSlider
        label="Enderezar"
        min={-45}
        max={45}
        value={angle}
        format={(v) => `${v.toFixed(1)}°`}
        onChange={setAngle}
      />
      <Sep />
      {RATIOS.map(([id]) => (
        <Chip key={id} on={ratio === id} onClick={() => setRatio(id)}>
          {id}
        </Chip>
      ))}
      <Sep />
      <OptButton
        icon="rotateLeft"
        label="Girar la imagen a la izquierda"
        onClick={() => editor.transformDoc('ccw')}
      />
      <OptButton
        icon="rotate"
        label="Girar la imagen a la derecha"
        onClick={() => editor.transformDoc('cw')}
      />
      <OptButton
        icon="flipH"
        label="Reflejar la imagen horizontal"
        onClick={() => editor.transformDoc('h')}
      />
      <OptButton icon="flipV" label="Reflejar la imagen vertical" onClick={() => editor.transformDoc('v')} />
    </>
  );
}

export const tool: ToolDef = {
  id: 'crop',
  label: 'Recortar',
  icon: 'crop',
  key: 'c',
  Options,
  controller: {
    activate: reset,
    deactivate: reset,
    down(p) {
      const { r } = useCrop.getState();
      const k = hit(p);
      if (r && k) drag = { k, at: p, r };
    },
    move(p) {
      if (!drag) return;
      const { ratio } = useCrop.getState();
      const n = dragCrop(drag.r, drag.k, p.x - drag.at.x, p.y - drag.at.y, ratioOf(ratio), editor.docRect);
      useCrop.setState({
        r: ratioOf(ratio)
          ? n
          : { x: Math.round(n.x), y: Math.round(n.y), w: Math.round(n.w), h: Math.round(n.h) },
      });
      redrawOverlay();
    },
    up: () => (drag = null),
    cancel() {
      if (drag) useCrop.setState({ r: drag.r });
      drag = null;
    },
    key(e) {
      if (e.key === 'Enter') {
        confirm();
        return true;
      }
      if (e.key === 'Escape' && isPending()) {
        reset();
        return true;
      }
      return false;
    },
    cursor(p) {
      const k = p && hit(p);
      if (!k) return 'default';
      if (k === 'move') return 'move';
      if (k === 'n' || k === 's') return 'ns-resize';
      if (k === 'e' || k === 'w') return 'ew-resize';
      return k === 'nw' || k === 'se' ? 'nwse-resize' : 'nesw-resize';
    },
    draw(g) {
      const { r, angle } = useCrop.getState();
      if (!r) return;
      const { vw, vh, z } = view.state;
      const [x, y] = view.toScreen(r.x, r.y);
      const w = r.w * z;
      const h = r.h * z;
      g.fillStyle = 'rgba(8,8,10,.6)';
      g.beginPath();
      g.rect(0, 0, vw, vh);
      g.rect(x, y, w, h);
      g.fill('evenodd');
      g.strokeStyle = 'rgba(255,255,255,.45)';
      g.lineWidth = 1;
      g.beginPath();
      const n = angle ? 6 : 3;
      for (let i = 1; i < n; i++) {
        g.moveTo(x + (w * i) / n, y);
        g.lineTo(x + (w * i) / n, y + h);
        g.moveTo(x, y + (h * i) / n);
        g.lineTo(x + w, y + (h * i) / n);
      }
      g.stroke();
      twoTone(g, () => g.rect(x, y, w, h));
      // Esquinas y lados en trazo grueso, fáciles de agarrar con el dedo.
      g.strokeStyle = '#fff';
      g.lineWidth = 4;
      g.lineCap = 'round';
      const L = Math.min(22, w / 3, h / 3);
      g.beginPath();
      for (const [cx, cy, dx, dy] of [
        [x, y, 1, 1],
        [x + w, y, -1, 1],
        [x, y + h, 1, -1],
        [x + w, y + h, -1, -1],
      ] as const) {
        g.moveTo(cx + dx * L, cy);
        g.lineTo(cx, cy);
        g.lineTo(cx, cy + dy * L);
      }
      for (const [cx, cy, dx, dy] of [
        [x + w / 2, y, L / 2, 0],
        [x + w / 2, y + h, L / 2, 0],
        [x, y + h / 2, 0, L / 2],
        [x + w, y + h / 2, 0, L / 2],
      ] as const) {
        g.moveTo(cx - dx, cy - dy);
        g.lineTo(cx + dx, cy + dy);
      }
      g.stroke();
      g.lineCap = 'butt';
    },
  },
};
