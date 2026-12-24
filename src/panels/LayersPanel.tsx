import { useRef, useState, type PointerEvent } from 'react';
import { editor, useEditor } from '@/core/editor';
import { uiActions } from '@/core/store';
import * as tree from '@/core/tree';
import type { BlendMode, Layer } from '@/core/types';
import { chooseFiles } from '@/files/open';
import { focusText } from '@/tools/text';
import { cx } from '@/ui/cx';
import { Icon } from '@/ui/icons';
import { IconButton } from '@/ui/kit';
import { rangeFill } from '@/ui/range';
import { openLayerMenu } from './LayerMenu';
import { LayerThumb, MaskThumb } from './Thumb';

export const BLENDS: readonly (readonly [string, readonly (readonly [BlendMode, string])[]])[] = [
  ['Básico', [['source-over', 'Normal']]],
  [
    'Oscurecer',
    [
      ['darken', 'Oscurecer'],
      ['multiply', 'Multiplicar'],
      ['color-burn', 'Subexponer color'],
    ],
  ],
  [
    'Aclarar',
    [
      ['lighten', 'Aclarar'],
      ['screen', 'Trama'],
      ['color-dodge', 'Sobreexponer color'],
      ['lighter', 'Sumar'],
    ],
  ],
  [
    'Contraste',
    [
      ['overlay', 'Superponer'],
      ['soft-light', 'Luz suave'],
      ['hard-light', 'Luz fuerte'],
    ],
  ],
  [
    'Comparar',
    [
      ['difference', 'Diferencia'],
      ['exclusion', 'Exclusión'],
    ],
  ],
  [
    'Color',
    [
      ['hue', 'Tono'],
      ['saturation', 'Saturación'],
      ['color', 'Color'],
      ['luminosity', 'Luminosidad'],
    ],
  ],
];

const ROW = 56;

function LayerHead({ layer }: { layer: Layer }) {
  return (
    <div className="grid gap-1 px-3 pt-2 pb-1">
      <div className="flex items-center gap-2">
        <select
          aria-label="Modo de fusión"
          title="Modo de fusión"
          value={layer.blend}
          onChange={(e) =>
            editor.updateLayer(layer.id, { blend: e.target.value as BlendMode }, 'Modo de fusión')
          }
          className="h-10 flex-1 rounded-[10px] bg-panel2 px-2.5 text-[13px]"
        >
          {BLENDS.map(([g, items]) => (
            <optgroup key={g} label={g}>
              {items.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <IconButton
          icon={layer.locked ? 'lock' : 'unlock'}
          label={layer.locked ? 'Desbloquear capa' : 'Bloquear capa'}
          pressed={layer.locked}
          onClick={() =>
            editor.updateLayer(layer.id, { locked: !layer.locked }, layer.locked ? 'Desbloquear' : 'Bloquear')
          }
        />
        <IconButton icon="more" label="Más acciones de la capa" onClick={() => openLayerMenu(layer.id)} />
      </div>
      <label className="flex items-center gap-2 text-[13px] text-muted">
        Opacidad
        <input
          type="range"
          aria-label="Opacidad de la capa"
          className="range h-9 flex-1"
          style={rangeFill(layer.opacity)}
          min={0}
          max={100}
          value={Math.round(layer.opacity * 100)}
          onChange={(e) =>
            editor.updateLayer(layer.id, { opacity: Number(e.target.value) / 100 }, 'Opacidad', 'opacity')
          }
          onPointerUp={() => editor.endMerge()}
          onKeyUp={() => editor.endMerge()}
        />
        <output className="w-10 text-right text-ink tabular-nums">{Math.round(layer.opacity * 100)}%</output>
      </label>
    </div>
  );
}

interface Drop {
  parent: string | null;
  index: number;
  /** Renglón donde se dibuja la guía y si es adentro de un grupo. */
  row: number;
  inside: boolean;
}

export function LayersPanel() {
  const { doc, activeId, editMask } = useEditor();
  // Los píxeles cambian sin crear objetos nuevos: rev hace que las miniaturas se refresquen.
  useEditor((s) => s.rev);
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; y: number; drop: Drop | null } | null>(null);
  if (!doc) return null;
  const rows = tree.flatten(doc.layers);
  const active = tree.find(doc.layers, activeId);

  const dropAt = (clientY: number, id: string): Drop | null => {
    const ul = list.current!;
    const y = clientY - ul.getBoundingClientRect().top + ul.scrollTop;
    const i = Math.min(rows.length - 1, Math.max(0, Math.floor(y / ROW)));
    const f = y / ROW - i;
    const r = rows[i]!;
    let d: Drop;
    if (r.layer.type === 'group' && r.layer.id !== id && f > 0.25 && f < 0.75)
      d = { parent: r.layer.id, index: r.layer.children.length, row: i, inside: true };
    else if (f < 0.5) d = { parent: r.parent, index: r.index + 1, row: i, inside: false };
    else if (r.layer.type === 'group' && r.layer.open && r.layer.id !== id)
      d = { parent: r.layer.id, index: r.layer.children.length, row: i + 1, inside: false };
    else d = { parent: r.parent, index: r.index, row: i + 1, inside: false };
    return tree.move(doc.layers, id, d.parent, d.index) === doc.layers ? null : d;
  };
  const grip = (id: string) => ({
    onPointerDown: (e: PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setDrag({ id, y: e.clientY, drop: null });
    },
    onPointerMove: (e: PointerEvent) => {
      if (drag?.id !== id) return;
      const ul = list.current!;
      const b = ul.getBoundingClientRect();
      if (e.clientY < b.top + 30) ul.scrollTop -= 8;
      if (e.clientY > b.bottom - 30) ul.scrollTop += 8;
      setDrag({ id, y: e.clientY, drop: dropAt(e.clientY, id) });
    },
    onPointerUp: () => {
      if (drag?.drop) editor.move(id, drag.drop.parent, drag.drop.index);
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
  });

  return (
    <div className="flex h-full flex-col" data-panel="layers">
      {active && <LayerHead layer={active} />}
      <ul
        ref={list}
        aria-label="Capas"
        className="relative m-0 flex-1 list-none overflow-y-auto overscroll-contain p-0"
      >
        {rows.map(({ layer: l, depth }) => {
          const on = l.id === activeId;
          return (
            <li
              key={l.id}
              data-layer={l.id}
              data-active={on || undefined}
              onContextMenu={(e) => {
                // Clic derecho, o dejar apretado en el celular.
                e.preventDefault();
                if (!drag) openLayerMenu(l.id);
              }}
              className={cx(
                'mx-2 flex items-center gap-1.5 rounded-xl pr-1',
                on && 'bg-accent-soft',
                drag?.id === l.id && 'opacity-40',
                !l.visible && 'text-dim',
              )}
              style={{ height: ROW, paddingLeft: 2 + depth * 16 }}
            >
              <IconButton
                icon={l.visible ? 'eye' : 'eyeOff'}
                label={l.visible ? `Ocultar ${l.name}` : `Mostrar ${l.name}`}
                onClick={() =>
                  editor.updateLayer(
                    l.id,
                    { visible: !l.visible },
                    l.visible ? 'Ocultar capa' : 'Mostrar capa',
                  )
                }
              />
              {l.clip && <Icon name="clip" className="size-4 text-accent" />}
              {l.type === 'group' && (
                <button
                  type="button"
                  aria-label={l.open ? 'Cerrar grupo' : 'Abrir grupo'}
                  aria-expanded={l.open}
                  className="grid size-7 flex-none place-items-center"
                  onClick={() =>
                    editor.apply({
                      doc: {
                        ...doc,
                        layers: tree.replace(doc.layers, l.id, () => ({ ...l, open: !l.open })),
                      },
                    })
                  }
                >
                  <Icon name={l.open ? 'down' : 'right'} className="size-4" />
                </button>
              )}
              <button
                type="button"
                aria-label={`Elegir ${l.name}`}
                onClick={() => editor.setActive(l.id)}
                onDoubleClick={() => l.type === 'text' && focusText()}
                className={cx(
                  'checker size-10 flex-none overflow-hidden rounded-lg border-2',
                  on && !editMask ? 'border-accent' : 'border-line',
                )}
              >
                <LayerThumb layer={l} />
              </button>
              {l.mask && (
                <button
                  type="button"
                  aria-label={`Editar la máscara de ${l.name}`}
                  aria-pressed={on && editMask}
                  onClick={() => editor.setActive(l.id, true)}
                  className={cx(
                    'relative size-10 flex-none overflow-hidden rounded-lg border-2',
                    on && editMask ? 'border-accent' : 'border-line',
                    !l.mask.enabled && 'opacity-40',
                  )}
                >
                  <MaskThumb mask={l.mask} doc={doc} rev={l.mask.bmp.rev} />
                </button>
              )}
              <button
                type="button"
                onClick={() => editor.setActive(l.id)}
                onDoubleClick={() => openLayerMenu(l.id, 'rename')}
                className="h-full flex-1 overflow-hidden px-1 text-left text-[13.5px] text-ellipsis whitespace-nowrap"
                title={l.name}
              >
                {l.name}
                {l.opacity < 1 && (
                  <span className="ml-1.5 text-xs text-muted">{Math.round(l.opacity * 100)}%</span>
                )}
              </button>
              {l.locked && <Icon name="lock" className="size-4 text-muted" />}
              <span
                {...grip(l.id)}
                aria-hidden="true"
                title="Arrastrar para ordenar"
                className="grid h-full w-9 flex-none cursor-grab touch-none place-items-center text-dim"
              >
                <Icon name="grip" />
              </span>
            </li>
          );
        })}
        {drag?.drop && (
          <i
            className={cx(
              'pointer-events-none absolute inset-x-1 z-10 rounded',
              drag.drop.inside ? 'border-2 border-accent' : 'h-[3px] bg-accent',
            )}
            style={{
              top: drag.drop.row * ROW - (drag.drop.inside ? 0 : 1),
              height: drag.drop.inside ? ROW : undefined,
            }}
          />
        )}
      </ul>
      <div className="flex justify-between px-2 py-1.5" role="toolbar" aria-label="Acciones de capas">
        <IconButton icon="plus" label="Capa vacía nueva" onClick={() => editor.addEmpty()} />
        <IconButton
          icon="image"
          label="Agregar una imagen como capa"
          onClick={() => chooseFiles({ asNew: false, multiple: true })}
        />
        <IconButton
          icon="mask"
          label="Agregar máscara"
          disabled={!active || !!active.mask}
          onClick={() => {
            editor.addMask();
            uiActions.toast('Máscara lista: con el pincel ocultás o mostrás partes de la capa');
          }}
        />
        <IconButton icon="group" label="Agrupar" disabled={!active} onClick={() => editor.group()} />
        <IconButton
          icon="duplicate"
          label="Duplicar capa"
          disabled={!active}
          onClick={() => editor.duplicate()}
        />
        <IconButton icon="trash" label="Eliminar capa" disabled={!active} onClick={() => editor.remove()} />
      </div>
    </div>
  );
}
