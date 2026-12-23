import { editor, useEditor } from '@/core/editor';
import * as tree from '@/core/tree';
import { Chip, OptButton, Sep } from '../options';
import type { ToolDef } from '../types';
import {
  cancelTransform,
  centerBox,
  confirmTransform,
  controller,
  fitBox,
  flipBox,
  quickAdjust,
  rotateBy,
  useTransform,
} from './controller';

function Options() {
  const { session, keepRatio } = useTransform();
  const layer = useEditor((s) => (s.doc ? tree.find(s.doc.layers, s.activeId) : null));
  const clip = useEditor((s) => s.clip);
  const isText = layer?.type === 'text';
  if (!layer) return null;
  return (
    <>
      {session && (
        <>
          <OptButton icon="check" primary onClick={confirmTransform}>
            Aplicar
          </OptButton>
          <OptButton icon="close" onClick={() => void cancelTransform()}>
            Cancelar
          </OptButton>
          <span className="flex-none text-xs text-muted tabular-nums" data-transform-info>
            {Math.round(Math.abs(session.box.w * session.box.sx))} ×{' '}
            {Math.round(Math.abs(session.box.h * session.box.sy))} px ·{' '}
            {Math.round((session.box.angle * 180) / Math.PI)}°
          </span>
          <Sep />
        </>
      )}
      <OptButton icon="duplicate" label="Duplicar" caption="Duplicar" onClick={() => editor.duplicate()} />
      <OptButton icon="trash" label="Eliminar capa" caption="Eliminar" onClick={() => editor.remove()} />
      {clip > 0 && <OptButton icon="paste" label="Pegar" caption="Pegar" onClick={() => editor.paste()} />}
      <Sep />
      <OptButton
        icon="rotate"
        label="Girar 90°"
        caption="Girar"
        onClick={() => quickAdjust(rotateBy(Math.PI / 2))}
      />
      {!isText && (
        <>
          <OptButton
            icon="flipH"
            label="Reflejar horizontal"
            caption="Reflejar"
            onClick={() => quickAdjust(flipBox('h'))}
          />
          <OptButton
            icon="flipV"
            label="Reflejar vertical"
            caption="Volcar"
            onClick={() => quickAdjust(flipBox('v'))}
          />
        </>
      )}
      <OptButton icon="center" label="Centrar" caption="Centrar" onClick={() => quickAdjust(centerBox)} />
      <OptButton icon="fit" label="Ajustar al lienzo" caption="Ajustar" onClick={() => quickAdjust(fitBox)} />
      <Sep />
      <OptButton
        icon="forward"
        label="Traer adelante"
        caption="Adelante"
        onClick={() => editor.nudgeOrder(layer.id, 1)}
      />
      <OptButton
        icon="backward"
        label="Llevar atrás"
        caption="Atrás"
        onClick={() => editor.nudgeOrder(layer.id, -1)}
      />
      {!isText && (
        <Chip on={keepRatio} onClick={() => useTransform.setState({ keepRatio: !keepRatio })}>
          Mantener proporción
        </Chip>
      )}
    </>
  );
}

export const tool: ToolDef = { id: 'move', label: 'Mover', icon: 'move', key: 'v', controller, Options };
