import { editor } from '@/core/editor';
import type { TextLayer, TextProps } from '@/core/types';
import { rememberColor } from '@/tools/state';
import { Button, Chips, ColorField, Field, Slider } from '@/ui/kit';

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

export function TextPanel({ layer }: { layer: TextLayer }) {
  const t = layer.text;
  const set = (p: Partial<TextProps>, key?: string) => editor.setText(layer.id, { ...t, ...p }, key);
  const end = () => editor.endMerge();
  return (
    <div className="grid gap-3 p-3" data-text-panel>
      <textarea
        data-text-input
        aria-label="Texto"
        value={t.text}
        rows={2}
        onChange={(e) => set({ text: e.target.value }, 'text')}
        onBlur={end}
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
      <div className="grid grid-cols-2 items-end gap-2">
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
            ['center', 'Centro'],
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
    </div>
  );
}
