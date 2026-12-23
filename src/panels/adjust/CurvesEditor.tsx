import { useMemo, useRef, useState } from 'react';
import { LINE } from '@/core/adjust/defaults';
import { curveFn } from '@/core/adjust/tone';
import type { CurveChannel, CurvePoint, CurvesAdj } from '@/core/adjust/types';
import { editor } from '@/core/editor';
import { clamp } from '@/core/util';
import { Button } from '@/ui/kit';
import { useHistogram } from './below';
import { CHANNEL_COLORS, ChannelChips, HistogramView, useSize } from './controls';

const PAD = 12;
const MAX_POINTS = 14;
/** Distancia (px) a la que un dedo agarra un punto, y a la que lo saca si se arrastra afuera. */
const GRAB = 26;
const OUT = 34;

const isLine = (p: readonly CurvePoint[]): boolean =>
  p.length === 2 && p.every((q, i) => q[0] === LINE[i]![0] && q[1] === LINE[i]![1]);

interface Drag {
  i: number;
  /** Puntos al empezar (con el nuevo, si se agregó uno). */
  pts: readonly CurvePoint[];
  dx: number;
  dy: number;
  removed: boolean;
}

export function CurvesEditor({
  id,
  adj,
  set,
}: {
  id: string;
  adj: CurvesAdj;
  set: (a: CurvesAdj, label: string, key?: string) => void;
}) {
  const [ch, setCh] = useState<CurveChannel>('rgb');
  const [sel, setSel] = useState<number | null>(null);
  const hist = useHistogram(id);
  const [box, W, H] = useSize<HTMLDivElement>();
  const drag = useRef<Drag | null>(null);
  const pts = adj[ch];
  const w = Math.max(1, W - PAD * 2);
  const h = Math.max(1, H - PAD * 2);
  const sx = (v: number) => PAD + (v / 255) * w;
  const sy = (v: number) => PAD + (1 - v / 255) * h;
  const color = CHANNEL_COLORS[ch];

  const line = (p: readonly CurvePoint[]) => {
    const f = curveFn(p);
    let d = '';
    for (let i = 0; i <= 128; i++)
      d += `${i ? 'L' : 'M'}${sx((i * 255) / 128).toFixed(1)} ${sy(f((i * 255) / 128)).toFixed(1)}`;
    return d;
  };
  const others = useMemo(
    () => (['r', 'g', 'b'] as const).filter((c) => c !== ch && !isLine(adj[c])),
    [adj, ch],
  );

  const put = (p: readonly CurvePoint[], key?: string, label = 'Curvas') =>
    set({ ...adj, [ch]: p }, label, key);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const b = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - b.left;
    const y = e.clientY - b.top;
    let best = -1;
    let dist = GRAB;
    pts.forEach((p, i) => {
      const d = Math.hypot(sx(p[0]) - x, sy(p[1]) - y);
      if (d < dist) {
        best = i;
        dist = d;
      }
    });
    editor.endMerge();
    let list = pts;
    if (best < 0) {
      const vx = Math.round(clamp(((x - PAD) / w) * 255, 0, 255));
      const vy = Math.round(clamp((1 - (y - PAD) / h) * 255, 0, 255));
      if (pts.length >= MAX_POINTS || pts.some((p) => Math.abs(p[0] - vx) < 3)) return;
      // Cerca de la línea, el punto nace sobre ella: agregar no cambia la foto hasta que se mueve.
      const on = curveFn(pts)(vx);
      const near = Math.abs(sy(on) - y) < GRAB;
      list = [...pts, [vx, near ? Math.round(on) : vy] as const].sort((p, q) => p[0] - q[0]);
      best = list.findIndex((p) => p[0] === vx);
      put(list, 'curva');
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = list[best]!;
    drag.current = { i: best, pts: list, dx: sx(p[0]) - x, dy: sy(p[1]) - y, removed: false };
    setSel(best);
  };

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const b = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - b.left;
    const y = e.clientY - b.top;
    const inner = d.i > 0 && d.i < d.pts.length - 1;
    const out = inner && (x < -OUT || y < -OUT || x > b.width + OUT || y > b.height + OUT);
    if (out) {
      if (!d.removed)
        put(
          d.pts.filter((_, i) => i !== d.i),
          'curva',
        );
      d.removed = true;
      setSel(null);
      return;
    }
    const lo = d.i > 0 ? d.pts[d.i - 1]![0] + 2 : 0;
    const hi = d.i < d.pts.length - 1 ? d.pts[d.i + 1]![0] - 2 : 255;
    const nx = Math.round(clamp(((x + d.dx - PAD) / w) * 255, lo, hi));
    const ny = Math.round(clamp((1 - (y + d.dy - PAD) / h) * 255, 0, 255));
    const old = d.pts[d.i]!;
    if (!d.removed && old[0] === nx && old[1] === ny) return;
    d.removed = false;
    d.pts = d.pts.map((p, i) => (i === d.i ? [nx, ny] : p));
    setSel(d.i);
    put(d.pts, 'curva');
  };

  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    editor.endMerge();
  };

  const picked = sel !== null ? pts[sel] : undefined;
  const removable = sel !== null && sel > 0 && sel < pts.length - 1;
  const remove = () => {
    editor.endMerge();
    put(
      pts.filter((_, i) => i !== sel),
      undefined,
      'Quitar punto',
    );
    setSel(null);
  };

  return (
    <div className="grid gap-2.5">
      <ChannelChips value={ch} onChange={(c) => (setCh(c), setSel(null))} changed={(c) => !isLine(adj[c])} />
      <div
        ref={box}
        data-curve
        role="application"
        aria-label="Curva: tocá para agregar un punto y arrastralo"
        className="relative h-[200px] max-md:h-[168px] cursor-crosshair touch-none overflow-hidden rounded-[10px] border border-line bg-bg select-none"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="absolute inset-3">
          <HistogramView data={hist} channel={ch} className="size-full" />
        </div>
        {W > 0 && (
          <svg width={W} height={H} className="pointer-events-none absolute inset-0" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <g key={i} stroke="#fff" strokeOpacity={i % 4 ? 0.07 : 0.16}>
                <path d={`M${PAD + (w * i) / 4} ${PAD}v${h}M${PAD} ${PAD + (h * i) / 4}h${w}`} />
              </g>
            ))}
            <path
              d={`M${PAD} ${PAD + h}L${PAD + w} ${PAD}`}
              stroke="#fff"
              strokeOpacity={0.18}
              strokeDasharray="3 4"
            />
            {others.map((c) => (
              <path
                key={c}
                d={line(adj[c])}
                fill="none"
                stroke={CHANNEL_COLORS[c]}
                strokeOpacity={0.45}
                strokeWidth={1.2}
              />
            ))}
            <path d={line(pts)} fill="none" stroke={color} strokeWidth={2} />
            {pts.map((p, i) => (
              <circle
                key={i}
                data-curve-point
                cx={sx(p[0])}
                cy={sy(p[1])}
                r={i === sel ? 7 : 5.5}
                fill={i === sel ? color : '#101216'}
                stroke={i === sel ? '#fff' : color}
                strokeWidth={2}
              />
            ))}
          </svg>
        )}
      </div>
      <div className="flex min-h-10 items-center justify-between gap-2 text-[12.5px] text-muted">
        {picked ? (
          <span className="tabular-nums">
            Entrada <b className="text-ink">{picked[0]}</b> · Salida <b className="text-ink">{picked[1]}</b>
          </span>
        ) : (
          <span>Tocá la curva para agregar un punto. Para sacarlo, arrastralo afuera.</span>
        )}
        {removable && (
          <Button icon="trash" onClick={remove} className="min-h-10 !px-2.5 text-[13px]">
            Quitar punto
          </Button>
        )}
        {!removable && !isLine(pts) && (
          <Button
            onClick={() => (editor.endMerge(), put(LINE, undefined, 'Restablecer curva'), setSel(null))}
            className="min-h-10 !px-2.5 text-[13px]"
          >
            Enderezar
          </Button>
        )}
      </div>
    </div>
  );
}
