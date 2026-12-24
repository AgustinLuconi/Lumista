import { useEffect } from 'react';
import { editor } from '@/core/editor';
import type { TextLayer, TextProps } from '@/core/types';
import { rememberColor } from '@/tools/state';
import { Button, Chips, ColorField, Field, Slider } from '@/ui/kit';
import { rangeFill } from '@/ui/range';

export const FONTS: readonly string[] = [
  'Outfit',
  'Inter',
  'Montserrat',
  'Poppins',
  'Bebas Neue',
  'Anton',
  'Oswald',
  'Playfair Display',
  'Roboto Slab',
  'Lobster',
  'Pacifico',
  'Permanent Marker',
  'Caveat',
  'Bangers',
  'Righteous',
];

let writingEnd: ReturnType<typeof setTimeout> | undefined;
/** Marca que se está escribiendo (en el celular esconde las barras; ver index.css). */
function writing(on: boolean, wait = 0): void {
  clearTimeout(writingEnd);
  if (on) document.body.dataset.writing = '';
  else writingEnd = setTimeout(() => delete document.body.dataset.writing, wait);
}

export function TextPanel({ layer }: { layer: TextLayer }) {
  const t = layer.text;
  const set = (p: Partial<TextProps>, key?: string) => editor.setText(layer.id, { ...t, ...p }, key);
  const end = () => editor.endMerge();
  useEffect(() => () => writing(false), []);
  return (
    <div className="grid gap-3 p-3" data-text-panel>
      <textarea
        data-text-input
        aria-label="Texto"
        value={t.text}
        rows={2}
        onChange={(e) => set({ text: e.target.value }, 'text')}
        onFocus={() => writing(true)}
        onBlur={() => {
          end();
          // Las barras vuelven recién cuando terminó el toque: si no, se corre lo que se está tocando.
          writing(false, 350);
          // Un texto vacío no se ve ni se puede tocar: no queda como capa perdida.
          if (!t.text.trim()) editor.remove(layer.id);
        }}
        className="min-h-[60px] w-full resize-y rounded-lg border border-line bg-panel2 px-2.5 py-2 text-base"
      />
      <div className="grid grid-cols-[1fr_auto_auto] items-end gap-2">
        <Field label="Fuente">
          <select
            value={t.font}
            onChange={(e) => set({ font: e.target.value })}
            className="h-10 w-full rounded-lg border border-line bg-panel2 px-2 text-base"
            style={{ fontFamily: `"${t.font}"` }}
          >
            {FONTS.map((f) => (
              <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>
                {f}
              </option>
            ))}
          </select>
        </Field>
        <Button
          pressed={t.weight >= 600}
          title="Negrita"
          onClick={() => set({ weight: t.weight >= 600 ? 400 : 700 })}
        >
          <b>N</b>
        </Button>
        <Button pressed={t.italic} title="Cursiva" onClick={() => set({ italic: !t.italic })}>
          <i>C</i>
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-2 [&>*]:min-w-[132px] [&>*]:flex-1">
        <ColorField
          label="Color"
          value={t.color}
          onChange={(color) => set({ color }, 'color')}
          onCommit={(c) => (rememberColor(c), end())}
        />
        <Chips
          label="Alineación"
          value={t.align}
          onChange={(align) => set({ align })}
          options={[
            ['left', 'Izq.'],
            ['center', 'Med.'],
            ['right', 'Der.'],
          ]}
        />
      </div>
      <Slider
        label="Tamaño"
        min={6}
        max={Math.max(400, Math.round(editor.doc.height / 2))}
        value={Math.round(t.size)}
        format={(v) => `${v} px`}
        onChange={(size) => set({ size }, 'size')}
        onCommit={end}
      />
      <Slider
        label="Interlineado"
        min={0.7}
        max={2.5}
        step={0.05}
        value={t.lineHeight}
        format={(v) => v.toFixed(2)}
        onChange={(lineHeight) => set({ lineHeight }, 'lh')}
        onCommit={end}
      />
      <Slider
        label="Espacio entre letras"
        min={-100}
        max={600}
        step={5}
        value={t.spacing}
        onChange={(spacing) => set({ spacing }, 'sp')}
        onCommit={end}
      />
      <Effect
        label="Contorno"
        on={t.outline}
        make={() => ({ color: '#ffffff', width: 6 })}
        value={t.outline?.width ?? 0}
        max={25}
        set={(o, key) => set({ outline: o }, key)}
        change={(o, width) => ({ ...o, width })}
      />
      <Effect
        label="Sombra"
        on={t.shadow}
        make={() => ({ color: '#000000', strength: 60 })}
        value={t.shadow?.strength ?? 0}
        max={100}
        set={(o, key) => set({ shadow: o }, key)}
        change={(o, strength) => ({ ...o, strength })}
      />
    </div>
  );
}

/** Efecto que se prende y se apaga, con su color y su fuerza. */
function Effect<T extends { color: string }>({
  label,
  on,
  make,
  value,
  max,
  set,
  change,
}: {
  label: string;
  on: T | undefined;
  make: () => T;
  value: number;
  max: number;
  set: (o: T | undefined, key?: string) => void;
  change: (o: T, v: number) => T;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button className="min-h-10 w-24" pressed={!!on} onClick={() => set(on ? undefined : make())}>
        {label}
      </Button>
      {on && (
        <>
          <input
            type="color"
            aria-label={`Color: ${label.toLowerCase()}`}
            value={on.color}
            onChange={(e) => set({ ...on, color: e.target.value }, `${label}-c`)}
            onBlur={() => editor.endMerge()}
            className="size-10 flex-none rounded-lg border border-line bg-panel2 p-0.5"
          />
          <input
            type="range"
            aria-label={label === 'Sombra' ? 'Fuerza de la sombra' : 'Ancho del contorno'}
            className="range h-10 flex-1"
            style={rangeFill((value - 1) / (max - 1))}
            min={1}
            max={max}
            value={value}
            onChange={(e) => set(change(on, Number(e.target.value)), `${label}-v`)}
            onPointerUp={() => editor.endMerge()}
            onKeyUp={() => editor.endMerge()}
          />
        </>
      )}
    </div>
  );
}
