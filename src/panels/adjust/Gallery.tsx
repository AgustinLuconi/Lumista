import type { ReactNode } from 'react';
import { defaultAdjustment } from '@/core/adjust/defaults';
import type { LutAdj } from '@/core/adjust/types';
import { editor, useEditor } from '@/core/editor';
import * as tree from '@/core/tree';
import type { Layer } from '@/core/types';
import { Icon, type IconName } from '@/ui/icons';
import { Button } from '@/ui/kit';
import { useSmall } from './below';
import { FILTER_KINDS, FILTERS } from './filter-meta';
import { openFilter } from './filter-session';
import { ADJUSTMENTS } from './meta';
import { pickCube } from './pick-cube';
import { PresetStrip } from './Presets';

function Tile({ icon, children, onClick }: { icon: IconName; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-[66px] flex-col items-center justify-center gap-1 rounded-[10px] border border-line bg-panel2 px-1 text-center text-[11.5px] leading-[1.15] font-semibold hover:border-accent"
    >
      <Icon name={icon} />
      {children}
    </button>
  );
}

const Title = ({ children }: { children: ReactNode }) => (
  <h3 className="mt-4 mb-2 text-xs font-bold text-muted first:mt-0">{children}</h3>
);

const addLut = (l: LutAdj) => void editor.addAdjustment(l, l.name);

/** La capa de imagen más cercana hacia abajo (o la primera que haya). */
function nearestImage(layers: readonly Layer[], id: string | null): Layer | null {
  const flat = [...tree.walk(layers)];
  const i = flat.findIndex((l) => l.id === id);
  const ok = (l: Layer) => l.type === 'raster' && l.visible && !l.locked;
  return flat.slice(0, Math.max(0, i)).reverse().find(ok) ?? flat.find(ok) ?? null;
}

export function Gallery({ header }: { header?: ReactNode }) {
  const small = useSmall(null, 200);
  const active = useEditor((s) => (s.doc ? tree.find(s.doc.layers, s.activeId) : null));
  const masked = useEditor((s) => s.sel !== null);
  const image = useEditor((s) => (s.doc ? nearestImage(s.doc.layers, s.activeId) : null));
  return (
    <div className="p-3" data-adjust-gallery>
      {header}
      <Title>Estilos</Title>
      <PresetStrip base={small} onPick={addLut} />
      <Title>{masked ? 'Ajustes, solo en lo seleccionado' : 'Ajustes'}</Title>
      <div className="grid grid-cols-4 gap-1.5">
        {ADJUSTMENTS.map((a) => (
          <Tile
            key={a.kind}
            icon={a.icon}
            onClick={() => editor.addAdjustment(defaultAdjustment(a.kind), a.name)}
          >
            {a.name}
          </Tile>
        ))}
        <Tile icon="cube" onClick={() => pickCube(addLut)}>
          LUT (.cube)
        </Tile>
      </div>
      <Title>{masked ? 'Filtros, solo en lo seleccionado' : 'Filtros'}</Title>
      {active?.type === 'raster' ? (
        <div className="grid grid-cols-4 gap-1.5">
          {FILTER_KINDS.map((k) => (
            <Tile key={k} icon={FILTERS[k].icon} onClick={() => openFilter(k)}>
              {FILTERS[k].name}
            </Tile>
          ))}
        </div>
      ) : (
        <div className="grid gap-2">
          <p className="m-0 text-[12.5px] text-muted">
            Los filtros cambian los píxeles de una capa de imagen. Primero elegí una.
          </p>
          {image && (
            <Button block icon="image" className="min-h-10" onClick={() => editor.setActive(image.id)}>
              <span className="truncate">Elegir “{image.name}”</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
