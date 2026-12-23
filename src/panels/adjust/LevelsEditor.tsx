import { useRef, useState } from 'react';
import { FLAT_LEVELS } from '@/core/adjust/defaults';
import { autoLevels } from '@/core/adjust/histogram';
import type { CurveChannel, LevelsAdj, LevelsChannel } from '@/core/adjust/types';
import { editor } from '@/core/editor';
import { clamp } from '@/core/util';
import { Button } from '@/ui/kit';
import { useHistogram } from './below';
import { CHANNEL_COLORS, ChannelChips, HistogramView } from './controls';
import { dec2 } from './meta';

const PAD = 12;

/** Barra con varias manijas: se agarra la más cercana al dedo. Valores 0..255. */
function Handles({
  items,
  onMove,
}: {
  items: readonly { id: string; label: string; v: number; fill: string; text: string }[];
  onMove: (id: string, v: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; off: number } | null>(null);
  const read = (e: React.PointerEvent) => {
    const b = ref.current!.getBoundingClientRect();
    return ((e.clientX - b.left - PAD) / (b.width - PAD * 2)) * 255;
  };
  return (
    <div
      ref={ref}
      className="relative h-10 cursor-pointer touch-none select-none"
      onPointerDown={(e) => {
        if (drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
        const v = read(e);
        // Con dos manijas en el mismo lugar, se elige la que puede moverse hacia el lado del dedo.
        const best = items.reduce((a, b) => {
          const da = Math.abs(a.v - v);
          const db = Math.abs(b.v - v);
          return db < da || (db === da && v >= b.v) ? b : a;
        });
        e.currentTarget.setPointerCapture(e.pointerId);
        editor.endMerge();
        const near = Math.abs(best.v - v) < 22;
        drag.current = { id: best.id, off: near ? best.v - v : 0 };
        if (!near) onMove(best.id, clamp(v, 0, 255));
      }}
      onPointerMove={(e) =>
        drag.current && onMove(drag.current.id, clamp(read(e) + drag.current.off, 0, 255))
      }
      onPointerUp={() => ((drag.current = null), editor.endMerge())}
      onPointerCancel={() => ((drag.current = null), editor.endMerge())}
    >
      {items.map((it) => (
        <div
          key={it.id}
          role="slider"
          tabIndex={0}
          aria-label={it.label}
          aria-valuemin={0}
          aria-valuemax={255}
          aria-valuenow={Math.round(it.v)}
          aria-valuetext={it.text}
          onKeyDown={(e) => {
            const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (!k) return;
            e.preventDefault();
            onMove(it.id, clamp(it.v + k * (e.shiftKey ? 10 : 1), 0, 255));
          }}
          onKeyUp={() => editor.endMerge()}
          className="absolute top-0 -ml-[9px] w-[18px]"
          style={{ left: `calc(${PAD}px + (100% - ${PAD * 2}px) * ${it.v / 255})` }}
        >
          <svg viewBox="0 0 18 22" className="block w-[18px]" aria-hidden>
            <path d="M9 1 17 10v10.5H1V10Z" fill={it.fill} stroke="#fff" strokeWidth={1.6} />
          </svg>
        </div>
      ))}
    </div>
  );
}

const same = (a: LevelsChannel, b: LevelsChannel) =>
  a.black === b.black &&
  a.white === b.white &&
  a.gamma === b.gamma &&
  a.outBlack === b.outBlack &&
  a.outWhite === b.outWhite;

export function LevelsEditor({
  id,
  adj,
  set,
}: {
  id: string;
  adj: LevelsAdj;
  set: (a: LevelsAdj, label: string, key?: string) => void;
}) {
  const [ch, setCh] = useState<CurveChannel>('rgb');
  const hist = useHistogram(id);
  const l = adj[ch];
  const put = (p: Partial<LevelsChannel>, key?: string, label = 'Niveles') =>
    set({ ...adj, [ch]: { ...l, ...p } }, label, key);
  // La manija del medio está en el tono que queda en gris medio.
  const mid = l.black + (l.white - l.black) * 0.5 ** l.gamma;
  const move = (h: string, v: number) => {
    const r = Math.round(v);
    if (h === 'black') put({ black: Math.min(r, l.white - 2) }, 'negros');
    else if (h === 'white') put({ white: Math.max(r, l.black + 2) }, 'blancos');
    else if (h === 'mid') {
      const t = clamp((v - l.black) / (l.white - l.black), 0.002, 0.93);
      put({ gamma: clamp(Math.round((Math.log(t) / Math.log(0.5)) * 100) / 100, 0.1, 9.99) }, 'medios');
    } else if (h === 'outBlack') put({ outBlack: r }, 'salida-negros');
    else put({ outWhite: r }, 'salida-blancos');
  };
  const color = CHANNEL_COLORS[ch];
  const bright = ch === 'rgb' ? '#fff' : color;
  return (
    <div className="grid gap-2.5">
      <ChannelChips value={ch} onChange={setCh} changed={(c) => !same(adj[c], FLAT_LEVELS)} />
      <div>
        <div className="relative h-[104px] overflow-hidden rounded-[10px] border border-line bg-bg">
          <div className="absolute inset-x-[11px] top-2 bottom-0">
            <HistogramView data={hist} channel={ch} className="size-full" />
            {[l.black, l.white].map((v, i) => (
              <i
                key={i}
                className="absolute inset-y-0 w-px bg-white/40"
                style={{ left: `${(v / 255) * 100}%` }}
              />
            ))}
          </div>
        </div>
        <Handles
          onMove={move}
          items={[
            { id: 'black', label: 'Negros', v: l.black, fill: '#000', text: String(l.black) },
            { id: 'mid', label: 'Medios tonos', v: mid, fill: '#8a8f99', text: dec2(l.gamma) },
            { id: 'white', label: 'Blancos', v: l.white, fill: bright, text: String(l.white) },
          ]}
        />
        <div className="-mt-2 grid grid-cols-3 text-[12.5px] text-muted tabular-nums">
          <span>
            Negros <b className="text-ink">{l.black}</b>
          </span>
          <span className="text-center">
            Medios <b className="text-ink">{dec2(l.gamma)}</b>
          </span>
          <span className="text-right">
            Blancos <b className="text-ink">{l.white}</b>
          </span>
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          icon="sparkle"
          className="min-h-10 flex-1"
          disabled={!hist}
          onClick={() => {
            if (!hist) return;
            editor.endMerge();
            put(autoLevels(hist[ch]), undefined, 'Niveles automáticos');
          }}
        >
          Automático
        </Button>
        <Button
          className="min-h-10"
          disabled={same(l, FLAT_LEVELS)}
          onClick={() => (editor.endMerge(), put(FLAT_LEVELS, undefined, 'Restablecer canal'))}
        >
          Limpiar canal
        </Button>
      </div>
      <div>
        <div className="mb-1 flex justify-between text-[12.5px] text-muted tabular-nums">
          <span>Salida</span>
          <span>
            <b className="text-ink">{l.outBlack}</b> a <b className="text-ink">{l.outWhite}</b>
          </span>
        </div>
        <div
          className="mx-3 h-3 rounded-sm"
          style={{ background: `linear-gradient(90deg, #000, ${bright})` }}
        />
        <Handles
          onMove={move}
          items={[
            {
              id: 'outBlack',
              label: 'Salida, negros',
              v: l.outBlack,
              fill: '#000',
              text: String(l.outBlack),
            },
            {
              id: 'outWhite',
              label: 'Salida, blancos',
              v: l.outWhite,
              fill: bright,
              text: String(l.outWhite),
            },
          ]}
        />
      </div>
    </div>
  );
}
