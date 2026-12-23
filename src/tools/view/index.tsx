import { view } from '@/core/view';
import { pickedColor, OptButton } from '../options';
import { rgbOrToast } from '../paint/pick';
import { colorAt } from '../sample';
import { redrawOverlay } from '../overlay';
import { rememberColor, setFg, useTools } from '../state';
import type { ToolDef, ToolPoint } from '../types';

let last: ToolPoint | null = null;
export const hand: ToolDef = {
  id: 'hand',
  label: 'Mano',
  icon: 'hand',
  key: 'h',
  controller: {
    down: (p) => (last = p),
    move(p) {
      if (last) view.pan(p.sx - last.sx, p.sy - last.sy);
      last = p;
    },
    up: () => (last = null),
    cancel: () => (last = null),
    cursor: () => 'grab',
  },
  Options: () => (
    <>
      <OptButton icon="fit" onClick={() => view.fit()}>
        Ver todo
      </OptButton>
      <OptButton icon="zoomIn" onClick={() => view.zoomAt(1)}>
        100%
      </OptButton>
    </>
  ),
};

let at: ToolPoint | null = null;
let color: string | null = null;
const sample = (p: ToolPoint) => {
  at = p;
  color = colorAt(p.x, p.y);
  redrawOverlay();
};
/** Cuentagotas. No está en la barra: se abre desde el selector de color o con la letra I. */
export const picker: ToolDef = {
  id: 'picker',
  label: 'Cuentagotas',
  icon: 'picker',
  key: 'i',
  controller: {
    down: sample,
    move: sample,
    up(p) {
      const c = rgbOrToast(p.x, p.y);
      at = null;
      if (c) {
        setFg(c);
        rememberColor(c);
        pickedColor();
      }
      redrawOverlay();
    },
    cancel: () => (at = null),
    deactivate: () => (at = null),
    cursor: () => 'crosshair',
    draw(g) {
      if (!at) return;
      // Lupa por encima del dedo, para ver el color que se va a tomar.
      const y = at.sy > 90 ? at.sy - 60 : at.sy + 60;
      g.beginPath();
      g.arc(at.sx, y, 26, 0, Math.PI * 2);
      g.fillStyle = color ?? '#888';
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = '#fff';
      g.stroke();
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(0,0,0,.5)';
      g.stroke();
    },
  },
  Options: function PickerOptions() {
    const fg = useTools((s) => s.fg);
    return (
      <span className="flex items-center gap-2 text-[13px] whitespace-nowrap text-muted">
        <i className="size-6 rounded-full border border-white/30" style={{ background: fg }} />
        Tocá la imagen para tomar un color
      </span>
    );
  },
};
