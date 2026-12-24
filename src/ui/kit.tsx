// Piezas de interfaz para los paneles de herramientas. Todas en español y con objetivos táctiles de 38-44 px.
import { useEffect, useRef, type ReactNode } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './icons';
import { rangeFill } from './range';

export function Section({
  title,
  children,
  className,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx('border-t border-line py-3 first:border-t-0 first:pt-1', className)}>
      {title && <h3 className="mb-2.5 text-xs font-bold text-muted">{title}</h3>}
      {children}
    </section>
  );
}

type BtnProps = {
  children?: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  danger?: boolean;
  ghost?: boolean;
  block?: boolean;
  icon?: IconName;
  title?: string;
  disabled?: boolean;
  className?: string;
  pressed?: boolean;
  submit?: boolean;
};

export function Button({
  children,
  onClick,
  primary,
  danger,
  ghost,
  block,
  icon,
  title,
  disabled,
  className,
  pressed,
  submit,
}: BtnProps) {
  return (
    <button
      type={submit ? 'submit' : 'button'}
      title={title}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-[38px] flex-none items-center justify-center gap-2 rounded-xl border px-3.5 font-semibold whitespace-nowrap disabled:cursor-default disabled:opacity-40',
        primary
          ? 'border-accent bg-accent text-on-accent hover:brightness-110'
          : ghost
            ? 'border-transparent bg-transparent hover:bg-panel2'
            : 'border-transparent bg-panel2 hover:brightness-125',
        danger && 'text-err',
        pressed && 'border-accent bg-accent-soft',
        block && 'w-full',
        className,
      )}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  onClick,
  disabled,
  pressed,
  className,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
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
        'inline-grid size-[38px] flex-none place-items-center rounded-[10px] hover:bg-panel2 disabled:opacity-40',
        pressed && 'bg-accent-soft text-accent',
        className,
      )}
    >
      <Icon name={icon} />
    </button>
  );
}

/** Deslizador: onChange mientras se mueve, onCommit al soltar (ahí conviene editor.commit()). */
export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  format = (v: number) => String(v),
  onChange,
  onCommit,
  onReset,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  format?: (v: number) => string;
  onChange?: (v: number) => void;
  onCommit?: (v: number) => void;
  onReset?: () => void;
}) {
  return (
    <label className="grid gap-1.5" onDoubleClick={onReset}>
      <span className="flex justify-between text-xs text-muted">
        {label}
        <output className="text-ink tabular-nums">{format(value)}</output>
      </span>
      <input
        type="range"
        aria-label={label}
        className="range h-7 w-full"
        style={rangeFill((value - min) / (max - min))}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange?.(Number(e.target.value))}
        onPointerUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
      />
    </label>
  );
}

const fieldCls = 'min-h-[38px] w-full rounded-lg border border-line bg-panel2 px-2.5 py-2 text-base';

export function Field({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      {label && <span className="text-xs text-muted">{label}</span>}
      {children}
    </label>
  );
}

export function ColorField({
  label,
  value,
  onChange,
  onCommit,
}: {
  label: string;
  value: string;
  onChange?: (v: string) => void;
  onCommit?: (v: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const commitRef = useRef(onCommit);
  useEffect(() => {
    commitRef.current = onCommit;
  });
  // El evento "change" nativo llega al cerrar el selector de color (React solo expone "input" como onChange).
  // Así cada color elegido es un paso de deshacer, sin esperar a que el campo pierda el foco.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fire = () => commitRef.current?.(el.value);
    el.addEventListener('change', fire);
    return () => el.removeEventListener('change', fire);
  }, []);
  return (
    <Field label={label}>
      <input
        ref={ref}
        type="color"
        className="h-[38px] w-full rounded-lg border border-line bg-panel2 p-0.5"
        value={value}
        onChange={(e) => {
          onChange?.(e.target.value);
        }}
        onBlur={(e) => commitRef.current?.(e.target.value)}
      />
    </Field>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label?: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <Field label={label}>
      <select className={fieldCls} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function TextField({
  label,
  value,
  placeholder,
  multiline,
  autoFocus,
  onChange,
  onCommit,
}: {
  label?: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  autoFocus?: boolean;
  onChange?: (v: string) => void;
  onCommit?: (v: string) => void;
}) {
  const props = {
    className: cx(fieldCls, multiline && 'min-h-[70px] resize-y'),
    value,
    placeholder,
    autoFocus,
    onChange: (e: { target: { value: string } }) => onChange?.(e.target.value),
    onBlur: (e: { target: { value: string } }) => onCommit?.(e.target.value),
  };
  return (
    <Field label={label}>{multiline ? <textarea {...props} /> : <input type="text" {...props} />}</Field>
  );
}

/** Botones de opción única. */
export function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(([v, t]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className="min-h-[34px] flex-1 rounded-lg border border-line bg-panel2 px-2.5 text-xs font-semibold aria-pressed:border-accent aria-pressed:bg-accent-soft"
        >
          {t}
        </button>
      ))}
    </div>
  );
}

/** Botón que abre el selector de archivos. Es un <button> real: se puede usar con teclado. */
export function FileButton({
  children,
  onFiles,
  accept = 'image/*',
  multiple = false,
  primary = false,
  block = true,
}: {
  children: ReactNode;
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  primary?: boolean;
  block?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button primary={primary} block={block} icon="upload" onClick={() => ref.current?.click()}>
        {children}
      </Button>
      <input
        ref={ref}
        type="file"
        hidden
        tabIndex={-1}
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

/** Mosaico cuadrado para galerías (plantillas, filtros, stickers). */
export function Tile({
  children,
  caption,
  onClick,
  title,
  pressed,
}: {
  children: ReactNode;
  caption?: string;
  onClick?: () => void;
  title?: string;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      title={title ?? caption}
      aria-pressed={pressed}
      onClick={onClick}
      className="relative grid aspect-square place-items-center overflow-hidden rounded-[10px] border border-line bg-panel2 p-0 text-[11px] font-semibold text-muted hover:brightness-125 aria-pressed:border-accent [&>canvas]:size-full [&>canvas]:object-cover [&>img]:size-full [&>img]:object-cover"
    >
      {children}
      {caption && (
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-1.5 py-1 text-left text-white">
          {caption}
        </span>
      )}
    </button>
  );
}

export const Hint = ({ children }: { children: ReactNode }) => (
  <p className="m-0 text-[12.5px] text-muted">{children}</p>
);
/** Estado vacío de un panel. `action` muestra un botón debajo (por ejemplo, subir una foto). */
export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="grid gap-3 rounded-[10px] border border-dashed border-line p-4 text-center text-[13px] text-muted">
    <p className="m-0">{children}</p>
    {action}
  </div>
);
export const Stack = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cx('grid gap-2', className)}>{children}</div>
);
export const Grid = ({
  cols = 2,
  children,
  className,
}: {
  cols?: 2 | 3 | 4;
  children: ReactNode;
  className?: string;
}) => (
  <div
    className={cx(
      'grid gap-2',
      cols === 2 ? 'grid-cols-2' : cols === 3 ? 'grid-cols-3' : 'grid-cols-4',
      className,
    )}
  >
    {children}
  </div>
);

/** Dibuja un canvas generado por código (miniaturas). */
export function CanvasView({ canvas, className }: { canvas: HTMLCanvasElement | null; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (host && canvas) host.replaceChildren(canvas);
  }, [canvas]);
  return (
    <div ref={ref} className={cx('size-full [&>canvas]:size-full [&>canvas]:object-cover', className)} />
  );
}

/** Botonera al pie de un diálogo que maneja su propio estado. */
export function DialogFooter({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4.5 mt-4 -mb-4.5 flex flex-wrap justify-end gap-2 border-t border-line px-4.5 pt-3 pb-4">
      {children}
    </div>
  );
}
