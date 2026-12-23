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
      <OptButton icon="duplicate" label="Duplicar" onClick={() => editor.duplicate()} />
      <OptButton icon="trash" label="Eliminar capa" onClick={() => editor.remove()} />
      <Sep />
      <OptButton icon="rotate" label="Girar 90°" onClick={() => quickAdjust(rotateBy(Math.PI / 2))} />
      {!isText && (
        <>
          <OptButton icon="flipH" label="Reflejar horizontal" onClick={() => quickAdjust(flipBox('h'))} />
          <OptButton icon="flipV" label="Reflejar vertical" onClick={() => quickAdjust(flipBox('v'))} />
        </>
      )}
      <OptButton icon="center" label="Centrar" onClick={() => quickAdjust(centerBox)} />
      <OptButton icon="fit" label="Ajustar al lienzo" onClick={() => quickAdjust(fitBox)} />
      <Sep />
      <OptButton icon="forward" label="Traer adelante" onClick={() => editor.nudgeOrder(layer.id, 1)} />
      <OptButton icon="backward" label="Llevar atrás" onClick={() => editor.nudgeOrder(layer.id, -1)} />
      {!isText && (
        <Chip on={keepRatio} onClick={() => useTransform.setState({ keepRatio: !keepRatio })}>
          Mantener proporción
        </Chip>
      )}
    </>
  );
}

export const tool: ToolDef = { id: 'move', label: 'Mover', icon: 'move', key: 'v', controller, Options };
