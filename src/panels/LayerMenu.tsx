import { useState } from 'react';
import { editor } from '@/core/editor';
import { uiActions } from '@/core/store';
import * as tree from '@/core/tree';
import { Icon, type IconName } from '@/ui/icons';
import { Button, TextField } from '@/ui/kit';

type Item = [IconName, string, () => void] | false | null | undefined;

function Menu({ id, focus, close }: { id: string; focus?: 'rename'; close: () => void }) {
  const l = tree.find(editor.doc.layers, id);
  const [name, setName] = useState(l?.name ?? '');
  if (!l) return null;
  const at = tree.locate(editor.doc.layers, id)!;
  const m = l.mask;
  const items: Item[] = [
    ['duplicate', 'Duplicar', () => editor.duplicate(id)],
    ['up', 'Subir un lugar', () => editor.nudgeOrder(id, 1)],
    ['down', 'Bajar un lugar', () => editor.nudgeOrder(id, -1)],
    at.index > 0 && [
      'clip',
      l.clip ? 'Soltar de la capa de abajo' : 'Recortar a la capa de abajo',
      () => editor.updateLayer(id, { clip: !l.clip }, 'Recortar a la capa de abajo'),
    ],
    !m && ['mask', 'Agregar máscara', () => editor.addMask(id)],
    !m && ['mask', 'Agregar máscara que oculta todo', () => editor.addMask(id, true)],
    m && [
      m.enabled ? 'eyeOff' : 'eye',
      m.enabled ? 'Desactivar máscara' : 'Activar máscara',
      () => editor.updateLayer(id, { mask: { ...m, enabled: !m.enabled } }, 'Activar o desactivar máscara'),
    ],
    m && ['invert', 'Invertir máscara', () => editor.invertMask(id)],
    m && l.type === 'raster' && ['check', 'Aplicar máscara a la capa', () => editor.removeMask(id, true)],
    m && ['close', 'Quitar máscara', () => editor.removeMask(id)],
    l.type === 'group'
      ? ['group', 'Desagrupar', () => editor.ungroup(id)]
      : ['group', 'Agrupar', () => editor.group(id)],
    (l.type === 'text' || l.type === 'group') && ['image', 'Convertir en imagen', () => editor.rasterize(id)],
    [
      'layers',
      l.type === 'group' ? 'Combinar grupo' : 'Combinar con la de abajo',
      () => editor.mergeDown(id),
    ],
    ['copy', 'Copia de todo lo visible', () => editor.stampVisible()],
    ['layers', 'Acoplar toda la imagen', () => editor.flatten()],
    ['trash', 'Eliminar', () => editor.remove(id)],
  ];
  const rename = () => {
    if (name.trim() && name !== l.name) editor.updateLayer(id, { name: name.trim() }, 'Cambiar nombre');
  };
  return (
    <div className="grid gap-3">
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          rename();
          close();
        }}
      >
        <div className="flex-1">
          <TextField
            label="Nombre"
            value={name}
            onChange={setName}
            onCommit={rename}
            autoFocus={focus === 'rename'}
          />
        </div>
        {name !== l.name && (
          <Button primary submit>
            Guardar
          </Button>
        )}
      </form>
      <div className="grid grid-cols-2 gap-1 max-md:grid-cols-1">
        {items.map(
          (i) =>
            i && (
              <button
                key={i[1]}
                type="button"
                onClick={() => {
                  close();
                  i[2]();
                }}
                className="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-left hover:bg-panel2"
              >
                <Icon name={i[0]} />
                {i[1]}
              </button>
            ),
        )}
      </div>
    </div>
  );
}

export function openLayerMenu(id: string, focus?: 'rename'): void {
  let close = () => {};
  close = uiActions.dialog('Capa', <Menu id={id} focus={focus} close={() => close()} />);
}
