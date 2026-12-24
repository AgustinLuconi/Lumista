// Controles propios de los ajustes: deslizador con color, histograma y canales.
import { useEffect, useRef, useState } from 'react';
import type { CurveChannel } from '@/core/adjust/types';
import type { Histogram } from '@/core/adjust/histogram';
import { editor } from '@/core/editor';
import { Icon } from '@/ui/icons';
import { cx } from '@/ui/cx';

/**
 * Deslizador: el valor se toca para volver al inicial (o doble toque en la barra).
 * `track` pinta la barra con un degradé; `curve` > 1 da más precisión en los valores chicos.
 */
export function AdjSlider({
  label,
  value,
  min = -100,
  max = 100,
  step = 1,
  initial = 0,
  format = String,
  track,
  curve = 1,
  onChange,
  onCommit = () => editor.endMerge(),
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  initial?: number;
  format?: (v: number) => string;
  track?: string;
  curve?: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
}) {
  const N = curve === 1 ? (max - min) / step : 1000;
  const pos = (v: number) => ((v - min) / (max - min)) ** (1 / curve);
  const val = (p: number) => {
    const v = min + p ** curve * (max - min);
    return Math.min(max, Math.max(min, Number((Math.round(v / step) * step).toFixed(3))));
  };
  const p = pos(value);
  const zero = min < 0 ? pos(0) : 0;
  const at = (f: number) => `calc(10px + (100% - 20px) * ${f})`;
  const reset = () => {
    onCommit();
    onChange(initial);
    onCommit();
  };
  const changed = value !== initial;
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <span className="w-[88px] flex-none leading-tight">{label}</span>
      <div className="relative h-10 flex-1 wide:h-8">
        <i
          className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-[#4a4a4a]"
          style={track ? { background: track } : undefined}
        />
        {!track && (
          <i
            className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-accent"
            style={
              min < 0
                ? { left: at(Math.min(p, zero)), width: `calc((100% - 20px) * ${Math.abs(p - zero)})` }
                : { left: 0, width: at(p) }
            }
          />
        )}
        <input
          type="range"
          aria-label={label}
          aria-valuetext={format(value)}
          min={0}
          max={N}
          step={1}
          value={Math.round(p * N)}
          onChange={(e) => onChange(val(Number(e.target.value) / N))}
          onPointerDown={onCommit}
          onPointerUp={onCommit}
          onPointerCancel={onCommit}
          onKeyUp={onCommit}
          onDoubleClick={reset}
          className="range range-bare absolute inset-0 size-full touch-pan-y"
        />
      </div>
      <button
        type="button"
        disabled={!changed}
        title={`Restablecer ${label.toLowerCase()}`}
        aria-label={`Restablecer ${label.toLowerCase()}`}
        onClick={reset}
        className="-mr-1 inline-flex h-10 w-[58px] wide:h-8 flex-none cursor-pointer items-center justify-end gap-1 rounded-md px-1 text-ink tabular-nums disabled:cursor-default"
      >
        {changed && <Icon name="rotateLeft" className="size-3.5 text-muted" />}
        {format(value)}
      </button>
    </div>
  );
}

export const CHANNEL_COLORS: Record<CurveChannel, string> = {
  rgb: '#e8eaf0',
  r: '#ff6b6b',
  g: '#4cd980',
  b: '#5b9dff',
};
const CHANNELS: readonly (readonly [CurveChannel, string])[] = [
  ['rgb', 'RGB'],
  ['r', 'Rojo'],
  ['g', 'Verde'],
  ['b', 'Azul'],
];

/** Elegir canal. Un punto marca los que ya tienen cambios. */
export function ChannelChips({
  value,
  onChange,
  changed,
}: {
  value: CurveChannel;
  onChange: (c: CurveChannel) => void;
  changed: (c: CurveChannel) => boolean;
}) {
  return (
    <div role="group" aria-label="Canal" className="grid grid-cols-4 gap-1.5">
      {CHANNELS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className="relative h-10 rounded-lg border border-line bg-panel2 text-[13px] font-semibold aria-pressed:border-accent aria-pressed:bg-accent-soft"
          style={{ color: CHANNEL_COLORS[id] }}
        >
          {label}
          {changed(id) && (
            <i className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-current" aria-hidden />
          )}
        </button>
      ))}
    </div>
  );
}

/** Histograma de fondo, estirado al tamaño del contenedor. */
export function HistogramView({
  data,
  channel,
  className,
}: {
  data: Histogram | null;
  channel: CurveChannel;
  className?: string;
}) {
  if (!data) return null;
  const h = data[channel];
  // Los extremos suelen ser picos enormes: no marcan la escala.
  const top = Math.max(1, ...h.slice(2, 254));
  let d = 'M0 100';
  for (let i = 0; i < 256; i++) d += `L${i} ${(100 - 94 * Math.min(1, Math.sqrt(h[i]! / top))).toFixed(1)}`;
  return (
    <svg
      viewBox="0 0 255 100"
      preserveAspectRatio="none"
      aria-hidden
      data-histogram
      className={cx('pointer-events-none', className)}
    >
      <path d={`${d}L255 100Z`} fill={CHANNEL_COLORS[channel]} fillOpacity={0.28} />
    </svg>
  );
}

/** Tamaño real de un elemento, en píxeles CSS. */
export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, number, number] {
  const ref = useRef<T>(null);
  const [s, set] = useState([0, 0] as [number, number]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => set([el.clientWidth, el.clientHeight]);
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, s[0], s[1]];
}
