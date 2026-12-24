import { useEffect, useRef, useState } from 'react';
import { cx } from '@/ui/cx';
import { Icon } from '@/ui/icons';

/** Antes y después: apretado muestra el original; un toque corto lo deja fijo hasta el próximo. */
export function HoldButton({
  label,
  text,
  className,
  onHold,
}: {
  label: string;
  /** Texto junto al ícono, donde hay lugar. */
  text?: string;
  className?: string;
  onHold: (on: boolean) => void;
}) {
  const [on, setOn] = useState(false);
  const press = useRef<{ t: number; was: boolean } | null>(null);
  const cb = useRef(onHold);
  useEffect(() => {
    cb.current = onHold;
  });
  const set = (v: boolean) => {
    if (v === on) return;
    setOn(v);
    onHold(v);
  };
  // Al irse el botón no queda el original a la vista.
  useEffect(() => () => cb.current(false), []);
  // Tocar cualquier otra cosa vuelve al resultado.
  useEffect(() => {
    if (!on) return;
    const off = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[data-hold], #stage')) return;
      setOn(false);
      cb.current(false);
    };
    addEventListener('pointerdown', off, true);
    return () => removeEventListener('pointerdown', off, true);
  }, [on]);
  const end = (e: React.PointerEvent) => {
    const p = press.current;
    press.current = null;
    if (p) set(e.timeStamp - p.t < 300 ? !p.was : false);
  };
  return (
    <button
      type="button"
      data-hold
      aria-label={label}
      title={`${label} (mantené apretado)`}
      aria-pressed={on}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press.current = { t: e.timeStamp, was: on };
        set(true);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      // Con el teclado no hay eventos de puntero.
      onClick={(e) => e.detail === 0 && set(!on)}
      onContextMenu={(e) => e.preventDefault()}
      className={cx(
        'inline-flex h-10 min-w-10 flex-none touch-none items-center justify-center gap-2 rounded-[10px] text-[13px] font-semibold whitespace-nowrap hover:bg-panel2 aria-pressed:bg-ink aria-pressed:text-on-accent',
        className,
      )}
    >
      <Icon name="compare" />
      {text && <span className="max-lg:hidden">{text}</span>}
    </button>
  );
}
