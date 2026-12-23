// Panel de ajustes: la galería para agregar y los controles de la capa de ajuste activa.
import { useCallback, useState } from 'react';
import { defaultAdjustment } from '@/core/adjust/defaults';
import type { Adjustment, LutAdj } from '@/core/adjust/types';
import { damage, editor, useEditor } from '@/core/editor';
import type { AdjustLayer, Layer } from '@/core/types';
import { uiActions } from '@/core/store';
import { useTools } from '@/tools/state';
import { Button, Hint, IconButton } from '@/ui/kit';
import { BasicEditor, BwEditor, HslEditor, LutEditor } from './ColorEditors';
import { CurvesEditor } from './CurvesEditor';
import { FilterPanel } from './FilterPanel';
import { useFilter } from './filter-session';
import { Gallery } from './Gallery';
import { HoldButton } from './HoldButton';
import { LevelsEditor } from './LevelsEditor';

const patch = (adj: Adjustment): Partial<Layer> => ({ adj }) as Partial<AdjustLayer>;

function Controls({ layer }: { layer: AdjustLayer }) {
  const { id, adj } = layer;
  const set = (a: Adjustment, label: string, key?: string) => editor.updateLayer(id, patch(a), label, key);
  switch (adj.kind) {
    case 'curves':
      return <CurvesEditor id={id} adj={adj} set={set} />;
    case 'levels':
      return <LevelsEditor id={id} adj={adj} set={set} />;
    case 'basic':
      return <BasicEditor id={id} adj={adj} set={set} />;
    case 'hsl':
      return <HslEditor adj={adj} set={set} />;
    case 'bw':
      return <BwEditor adj={adj} set={set} />;
    case 'lut': {
      const replace = (l: LutAdj) => {
        editor.endMerge();
        // El nombre de la capa sigue al estilo, salvo que la persona lo haya cambiado.
        const name = layer.name.startsWith(adj.name) ? { name: l.name } : {};
        editor.updateLayer(id, { ...patch({ ...l, amount: adj.amount }), ...name }, l.name);
      };
      return <LutEditor id={id} adj={adj} set={set} replace={replace} />;
    }
    case 'invert':
      return <Hint>Invierte los colores de todo lo que hay debajo.</Hint>;
  }
}

/** Controles de la capa de ajuste activa. */
export function AdjustEditor({ layer }: { layer: AdjustLayer }) {
  const [adding, setAdding] = useState(false);
  const { id, adj } = layer;
  const before = useCallback(
    (on: boolean) => {
      // Se oculta solo en pantalla: no es un cambio del documento.
      useEditor.setState((s) => {
        const skip = new Set(s.skip);
        if (on) skip.add(id);
        else skip.delete(id);
        return { skip: skip.size ? skip : null };
      });
      damage();
    },
    [id],
  );
  if (adding)
    return (
      <Gallery
        header={
          <Button
            ghost
            icon="undo"
            className="-mt-1 mb-2 -ml-2 min-h-10 !px-2"
            onClick={() => setAdding(false)}
          >
            Volver al ajuste
          </Button>
        }
      />
    );
  const fixed = adj.kind === 'invert' || adj.kind === 'lut';
  return (
    <div className="p-3 pt-0" data-adjust={adj.kind}>
      <div className="sticky top-0 z-10 -mx-3 mb-2 flex items-center gap-0.5 bg-panel px-3 py-1.5">
        <Button
          icon="plus"
          className="min-h-10 min-w-0 !flex-initial !gap-1.5 !px-2.5 text-[13px]"
          title="Agregar otro ajuste"
          onClick={() => setAdding(true)}
        >
          <span className="truncate">
            Otro<span className="phone:landscape:hidden"> ajuste</span>
          </span>
        </Button>
        <span className="flex-1" />
        <HoldButton label="Ver sin el ajuste" onHold={before} />
        {!fixed && (
          <IconButton
            icon="rotateLeft"
            label="Restablecer todo"
            className="!size-10"
            onClick={() => {
              editor.endMerge();
              editor.updateLayer(id, patch(defaultAdjustment(adj.kind)), 'Restablecer ajuste');
            }}
          />
        )}
        <IconButton
          icon="trash"
          label="Eliminar ajuste"
          className="!size-10"
          onClick={() => editor.remove(id)}
        />
      </div>
      {!layer.visible && (
        <div className="mb-2 flex items-center justify-between gap-2 text-[12.5px] text-muted">
          La capa está oculta: los cambios no se ven.
          <Button
            className="min-h-10"
            onClick={() => editor.updateLayer(id, { visible: true }, 'Mostrar capa')}
          >
            Mostrar
          </Button>
        </div>
      )}
      <Controls layer={layer} />
      <Button
        block
        icon="brush"
        className="mt-4 min-h-11"
        onClick={() => {
          if (layer.mask) editor.setActive(id, true);
          else editor.addMask(id);
          useTools.setState({ tool: 'brush', maskHide: true });
          uiActions.closeSheet();
          uiActions.toast('Pintá donde no querés el ajuste. Con Mostrar lo traés de vuelta.');
        }}
      >
        Pintar dónde se aplica
      </Button>
    </div>
  );
}

/** Galería para agregar ajustes y filtros. */
export function AdjustGallery() {
  const params = useFilter((s) => s.params);
  return params ? <FilterPanel params={params} /> : <Gallery />;
}
