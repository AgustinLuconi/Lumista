// Controles compactos para la barra de opciones: una fila que en el celular se desliza de costado.
import type { ReactNode } from 'react';
import { cx } from '@/ui/cx';
import { Icon, type IconName } from '@/ui/icons';
import { rangeFill } from '@/ui/range';
import { ValueInput } from '@/ui/ValueInput';
import { rememberColor, setBrush, setFg, swapColors, useTools, type BrushId } from './state';
import { MAX_BRUSH } from './brush-tool';
import { hintBrushSize } from './overlay';

export const Sep = () => <i className="mx-1 h-6 w-px flex-none bg-line" />;

export function OptButton({
  icon,
  label,
  caption,
  children,
  onClick,
  primary,
  disabled,
  pressed,
}: {
  icon: IconName;
  label?: string;
  /** Nombre corto debajo del ícono: en el celular no hay cartelitos al pasar el mouse. */
  caption?: string;
  children?: ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex h-10 min-w-10 flex-none items-center justify-center gap-1.5 rounded-[10px] px-2 text-[13px] font-semibold whitespace-nowrap hover:bg-panel2 disabled:opacity-35',
        primary && 'bg-accent text-on-accent hover:bg-accent hover:brightness-110',
        pressed && 'bg-accent-soft text-accent',
        caption && 'h-12 min-w-14 flex-col !gap-1 px-2 text-[12px] leading-none font-medium',
      )}
    >
      <Icon name={icon} />
      {caption}
      {children}
    </button>
  );
}

export function Chip({
  on,
  onClick,
  children,
  label,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className="group inline-flex h-10 flex-none items-center gap-2 rounded-[10px] px-3 text-[13px] font-semibold whitespace-nowrap text-muted hover:bg-panel2 aria-pressed:bg-accent-soft aria-pressed:text-ink"
    >
      <i aria-hidden className="size-2 rounded-full bg-dim group-aria-pressed:bg-accent" />
      {children}
    </button>
  );
}

/** Deslizador en línea: nombre, barra y valor. `curve` > 1 da más precisión en los valores chicos. */
export function OptSlider({
  label,
  value,
  min,
  max,
  onChange,
  onCommit,
  format = (v) => String(Math.round(v)),
  curve = 1,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  format?: (v: number) => string;
  curve?: number;
}) {
  const pos = ((value - min) / (max - min)) ** (1 / curve);
  return (
    <div className="flex flex-none items-center gap-2 text-[13px] text-muted">
      {label}
      <input
        type="range"
        aria-label={label}
        className="range h-10 w-28"
        style={rangeFill(pos)}
        min={0}
        max={1000}
        value={Math.round(pos * 1000)}
        onChange={(e) => onChange(min + (Number(e.target.value) / 1000) ** curve * (max - min))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
      <ValueInput
        label={label}
        value={value}
        min={min}
        max={max}
        scale={format(1) === '100%' ? 100 : 1}
        format={format}
        onChange={onChange}
        onCommit={onCommit}
      />
    </div>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function BrushSliders({
  id,
  fields = ['size', 'hardness', 'opacity'],
}: {
  id: BrushId;
  fields?: ('size' | 'hardness' | 'opacity' | 'flow')[];
}) {
  const b = useTools((s) => s.brushes[id]);
  return (
    <>
      {fields.includes('size') && (
        <OptSlider
          label="Tamaño"
          min={1}
          max={MAX_BRUSH}
          curve={3}
          value={b.size}
          onChange={(v) => {
            const size = Math.max(1, Math.round(v));
            setBrush(id, { size });
            hintBrushSize(size);
          }}
        />
      )}
      {fields.includes('hardness') && (
        <OptSlider
          label="Dureza"
          min={0}
          max={1}
          value={b.hardness}
          format={pct}
          onChange={(v) => setBrush(id, { hardness: v })}
        />
      )}
      {fields.includes('opacity') && (
        <OptSlider
          label="Opacidad"
          min={0.01}
          max={1}
          value={b.opacity}
          format={pct}
          onChange={(v) => setBrush(id, { opacity: v })}
        />
      )}
      {fields.includes('flow') && (
        <OptSlider
          label="Flujo"
          min={0.01}
          max={1}
          value={b.flow}
          format={pct}
          onChange={(v) => setBrush(id, { flow: v })}
        />
      )}
    </>
  );
}

/** Color principal con recientes; `both` muestra también el secundario y el botón de intercambiar. */
export function ColorPick({ both = false }: { both?: boolean }) {
  const { fg, bg, recent } = useTools();
  return (
    <div className="flex flex-none items-center gap-1.5">
      <input
        type="color"
        aria-label="Color"
        title="Color"
        value={fg}
        onChange={(e) => setFg(e.target.value)}
        onBlur={(e) => rememberColor(e.target.value)}
        className="size-10 flex-none rounded-lg border border-line bg-panel2 p-0.5"
      />
      {both && (
        <>
          <OptButton icon="swap" label="Intercambiar colores" onClick={swapColors} />
          <input
            type="color"
            aria-label="Color secundario"
            title="Color secundario"
            value={bg}
            onChange={(e) => useTools.setState({ bg: e.target.value })}
            className="size-10 flex-none rounded-lg border border-line bg-panel2 p-0.5"
          />
        </>
      )}
      <OptButton icon="picker" label="Tomar color de la imagen" onClick={() => pickColor()} />
      {recent.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Color ${c}`}
          aria-pressed={c === fg}
          onClick={() => setFg(c)}
          className="size-8 flex-none rounded-full border border-white/25 aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-accent"
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

let before: string | null = null;
/** Pasa al cuentagotas y, al elegir, vuelve a la herramienta anterior. */
export function pickColor(): void {
  before = useTools.getState().tool;
  useTools.setState({ tool: 'picker' });
}
export function pickedColor(): void {
  if (before) useTools.setState({ tool: before });
  before = null;
}
