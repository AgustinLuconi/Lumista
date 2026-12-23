import { useState } from 'react';
import { editor, useEditor } from '@/core/editor';
import { combine, feather, grow, invertSelection, type SelectMode } from '@/core/selection';
import { uiActions } from '@/core/store';
import { Button, DialogFooter, Slider } from '@/ui/kit';
import type { IconName } from '@/ui/icons';
import { Chip, OptButton, OptSlider, Sep } from '../options';
import type { ToolDef } from '../types';
import { controller, useSelect, type Shape } from './controller';
import { removeBackground, selectSubject } from './subject';

const SHAPES: [Shape, string, IconName][] = [
  ['rect', 'Rectángulo', 'selRect'],
  ['ellipse', 'Elipse', 'selEllipse'],
  ['lasso', 'Lazo', 'lasso'],
  ['wand', 'Varita', 'wand'],
];
const MODES: [SelectMode, string, IconName, string][] = [
  ['new', 'Selección nueva', 'modeNew', 'Nueva'],
  ['add', 'Sumar a la selección', 'modeAdd', 'Sumar'],
  ['subtract', 'Restar de la selección', 'modeSub', 'Restar'],
  ['intersect', 'Quedarse con lo que coincide', 'modeInt', 'Coincidir'],
];

export const invertSel = () => {
  const { sel } = editor.state;
  if (sel) editor.setSelection(invertSelection(sel), 'Invertir selección');
};

function EdgeDialog({ close }: { close: () => void }) {
  const [v, setV] = useState({ size: 0, soft: 0 });
  const sel = useEditor((s) => s.sel);
  return (
    <div className="grid gap-4">
      <Slider
        label="Agrandar o achicar"
        min={-100}
        max={100}
        value={v.size}
        format={(n) => `${n} px`}
        onChange={(size) => setV({ ...v, size })}
      />
      <Slider
        label="Suavizar el borde"
        min={0}
        max={200}
        value={v.soft}
        format={(n) => `${n} px`}
        onChange={(soft) => setV({ ...v, soft })}
      />
      <DialogFooter>
        <Button onClick={close}>Cancelar</Button>
        <Button
          primary
          disabled={!sel || (!v.size && !v.soft)}
          onClick={() => {
            const a = sel && grow(sel, v.size);
            const next = a && feather(a, v.soft);
            if (next) editor.setSelection(next, 'Ajustar borde');
            else uiActions.toast('Con esos valores no queda nada seleccionado', 'err');
            if (next) close();
          }}
        >
          Aplicar
        </Button>
      </DialogFooter>
    </div>
  );
}
export function openEdgeDialog(): void {
  let close = () => {};
  close = uiActions.dialog('Borde de la selección', <EdgeDialog close={() => close()} />);
}

function Options() {
  const s = useSelect();
  const has = useEditor((e) => e.sel !== null);
  return (
    <>
      {SHAPES.map(([id, label, icon]) => (
        <OptButton
          key={id}
          icon={icon}
          label={label}
          caption={label}
          pressed={s.shape === id}
          onClick={() => useSelect.setState({ shape: id })}
        ></OptButton>
      ))}
      <OptButton
        icon="subject"
        label="Seleccionar el sujeto con IA"
        onClick={() => void selectSubject((sel) => combine(editor.state.sel, sel, useSelect.getState().mode))}
        caption="Sujeto"
      />
      <OptButton
        icon="cutout"
        label="Quitar el fondo con IA"
        caption="Quitar fondo"
        onClick={() => void removeBackground()}
      />
      <Sep />
      {MODES.map(([id, label, icon, caption]) => (
        <OptButton
          key={id}
          icon={icon}
          label={label}
          caption={caption}
          pressed={s.mode === id}
          onClick={() => useSelect.setState({ mode: id })}
        />
      ))}
      {s.shape === 'wand' && (
        <>
          <Sep />
          <OptSlider
            label="Tolerancia"
            min={0}
            max={128}
            value={s.tolerance}
            onChange={(v) => useSelect.setState({ tolerance: Math.round(v) })}
          />
          <Chip on={s.contiguous} onClick={() => useSelect.setState({ contiguous: !s.contiguous })}>
            Solo lo conectado
          </Chip>
          <Chip on={s.allLayers} onClick={() => useSelect.setState({ allLayers: !s.allLayers })}>
            Todas las capas
          </Chip>
        </>
      )}
      <Sep />
      <OptButton icon="selAll" onClick={() => editor.selectAll()}>
        Todo
      </OptButton>
      <OptButton icon="invert" disabled={!has} onClick={invertSel}>
        Invertir
      </OptButton>
      <OptButton icon="feather" disabled={!has} onClick={openEdgeDialog}>
        Borde
      </OptButton>
    </>
  );
}

export const tool: ToolDef = {
  id: 'select',
  label: 'Selección',
  icon: 'selRect',
  key: 'm',
  controller,
  Options,
};
