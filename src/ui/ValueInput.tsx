import { useState } from 'react';

/** El número al lado de un deslizador: también se puede tocar y escribir el valor justo. */
export function ValueInput({
  label,
  value,
  min,
  max,
  scale = 1,
  format,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  /** 100 cuando 0..1 se muestra como porcentaje. */
  scale?: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  onCommit?: () => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const done = (typed: string) => {
    // Se cancela con Escape: ahí ya no hay texto pendiente.
    if (text === null) return;
    setText(null);
    const n = Number(typed.replace(',', '.').replace(/[^\d.-]/g, ''));
    if (!/\d/.test(typed) || Number.isNaN(n)) return;
    onChange(Math.min(max, Math.max(min, n / scale)));
    onCommit?.();
  };
  return (
    <input
      type="text"
      inputMode={min < 0 ? 'text' : 'decimal'}
      aria-label={`${label}: escribir el valor`}
      value={text ?? format(value)}
      onFocus={(e) => {
        setText(format(value));
        e.currentTarget.select();
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => done(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setText(null);
          const el = e.currentTarget;
          requestAnimationFrame(() => el.blur());
        }
      }}
      className="h-9 w-12 flex-none rounded-md border border-transparent bg-transparent px-1 text-right text-[13px] text-ink tabular-nums hover:border-line focus:border-accent focus:bg-panel2 focus:outline-none"
    />
  );
}
