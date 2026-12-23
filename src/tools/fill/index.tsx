// Rellenar: balde de pintura, degradado y relleno de la selección.
import { create } from 'zustand';
import { editor } from '@/core/editor';
import { antialias, floodMask } from '@/core/flood';
import { PixelEdit, paintTarget } from '@/core/pixel-edit';
import { fromMask, selectionCanvas } from '@/core/selection';
import { uiActions } from '@/core/store';
import { createCanvas, ctx2d, nextFrame } from '@/core/util';
import { view } from '@/core/view';
import { Chip, ColorPick, OptButton, OptSlider, Sep } from '../options';
import { redrawOverlay, twoTone } from '../overlay';
import { docPixels, dropDocPixels } from '../sample';
import { useTools } from '../state';
import type { ToolDef, ToolPoint } from '../types';

type Kind = 'bucket' | 'linear' | 'radial';
const useFill = create<{ kind: Kind; tolerance: number; opacity: number; toTransparent: boolean }>(() => ({
  kind: 'bucket',
  tolerance: 32,
  opacity: 1,
  toTransparent: false,
}));

const solid = (w: number, h: number, color: string) => {
  const c = createCanvas(w, h);
  const g = ctx2d(c, true);
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  return c;
};

/** Pinta con el color principal la selección, o toda la capa si no hay. */
export function fillSelection(): void {
  const t = paintTarget();
  if (!t) return;
  const e = new PixelEdit(t);
  const r = editor.state.sel?.bounds ?? editor.docRect;
  e.put(r, solid(r.w, r.h, useTools.getState().fg), { op: 'source-over', alpha: useFill.getState().opacity });
  e.commit('Rellenar');
}

async function bucket(p: ToolPoint): Promise<void> {
  const { doc } = editor;
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return;
  const { sel } = editor.state;
  if (sel && !sel.data[y * sel.w + x]) return uiActions.toast('Tocá adentro de la selección');
  const t = paintTarget();
  if (!t) return;
  const busy = doc.width * doc.height > 4e6 ? uiActions.busy('Rellenando…') : null;
  try {
    if (busy) await nextFrame().then(nextFrame);
    const px = docPixels(doc, null);
    const { tolerance, opacity } = useFill.getState();
    const m = fromMask(
      antialias(floodMask(px.data, doc.width, doc.height, x, y, tolerance, true), doc.width, doc.height),
      doc.width,
      doc.height,
    );
    if (!m) return;
    const r = m.bounds;
    const c = solid(r.w, r.h, useTools.getState().fg);
    const g = ctx2d(c, true);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(selectionCanvas(m, r), 0, 0);
    const e = new PixelEdit(t);
    e.put(r, c, { op: 'source-over', alpha: opacity });
    e.commit('Rellenar');
  } finally {
    busy?.done();
  }
}

let a: ToolPoint | null = null;
let b: ToolPoint | null = null;

function gradient(): void {
  if (!a || !b) return;
  const t = paintTarget();
  if (!t) return;
  const { kind, opacity, toTransparent } = useFill.getState();
  const { fg, bg } = useTools.getState();
  const r = editor.state.sel?.bounds ?? editor.docRect;
  const c = createCanvas(r.w, r.h);
  const g = ctx2d(c, true);
  g.translate(-r.x, -r.y);
  const k =
    kind === 'linear'
      ? g.createLinearGradient(a.x, a.y, b.x, b.y)
      : g.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y));
  k.addColorStop(0, fg);
  k.addColorStop(1, toTransparent ? `${fg}00` : bg);
  g.fillStyle = k;
  g.fillRect(r.x, r.y, r.w, r.h);
  const e = new PixelEdit(t);
  e.put(r, c, { op: 'source-over', alpha: opacity });
  e.commit('Degradado');
}

function Options() {
  const s = useFill();
  return (
    <>
      <Chip on={s.kind === 'bucket'} onClick={() => useFill.setState({ kind: 'bucket' })}>
        Balde
      </Chip>
      <Chip on={s.kind === 'linear'} onClick={() => useFill.setState({ kind: 'linear' })}>
        Degradado
      </Chip>
      <Chip on={s.kind === 'radial'} onClick={() => useFill.setState({ kind: 'radial' })}>
        Radial
      </Chip>
      <OptButton icon="fill" onClick={fillSelection}>
        Rellenar todo
      </OptButton>
      <Sep />
      {s.kind === 'bucket' ? (
        <OptSlider
          label="Tolerancia"
          min={0}
          max={128}
          value={s.tolerance}
          onChange={(v) => useFill.setState({ tolerance: Math.round(v) })}
        />
      ) : (
        <Chip on={s.toTransparent} onClick={() => useFill.setState({ toTransparent: !s.toTransparent })}>
          A transparente
        </Chip>
      )}
      <OptSlider
        label="Opacidad"
        min={0.01}
        max={1}
        value={s.opacity}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => useFill.setState({ opacity: v })}
      />
      <Sep />
      <ColorPick both />
    </>
  );
}

const reset = () => {
  a = b = null;
  redrawOverlay();
};
export const tool: ToolDef = {
  id: 'fill',
  label: 'Rellenar',
  icon: 'fill',
  key: 'g',
  controller: {
    deactivate() {
      reset();
      dropDocPixels();
    },
    down: (p) => (a = b = p),
    move(p) {
      if (!a) return;
      b = p;
      if (p.shift) {
        const n = (Math.round(Math.atan2(p.y - a.y, p.x - a.x) / (Math.PI / 4)) * Math.PI) / 4;
        const d = Math.hypot(p.x - a.x, p.y - a.y);
        b = { ...p, x: a.x + Math.cos(n) * d, y: a.y + Math.sin(n) * d };
      }
      redrawOverlay();
    },
    up(p) {
      if (!a || !b) return;
      if (useFill.getState().kind === 'bucket') void bucket(p);
      else if (Math.hypot(b.x - a.x, b.y - a.y) * view.state.z > 4) gradient();
      else uiActions.toast('Arrastrá sobre la imagen para marcar hacia dónde va el degradado');
      reset();
    },
    cancel: reset,
    cursor: () => 'crosshair',
    draw(g) {
      if (!a || !b || useFill.getState().kind === 'bucket') return;
      const p = view.toScreen(a.x, a.y);
      const q = view.toScreen(b.x, b.y);
      twoTone(g, () => (g.moveTo(...p), g.lineTo(...q)), 2);
      for (const [i, [x, y]] of [p, q].entries()) {
        g.beginPath();
        g.arc(x, y, 8, 0, Math.PI * 2);
        g.fillStyle = i ? useTools.getState().bg : useTools.getState().fg;
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#fff';
        g.stroke();
      }
    },
  },
  Options,
};
