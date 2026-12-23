import type { ReactNode } from 'react';
import { defaultAdjustment } from '@/core/adjust/defaults';
import type { LutAdj } from '@/core/adjust/types';
import { editor, useEditor } from '@/core/editor';
import { imageBelow } from '@/core/pixel-edit';
import * as tree from '@/core/tree';
import { Icon, type IconName } from '@/ui/icons';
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

export function Gallery({ header }: { header?: ReactNode }) {
  const small = useSmall(null, 200);
  const active = useEditor((s) => (s.doc ? tree.find(s.doc.layers, s.activeId) : null));
  const masked = useEditor((s) => s.sel !== null);
  const image = useEditor((s) => (s.doc ? imageBelow(s.doc.layers, s.activeId) : null));
  const target = active?.type === 'raster' ? active : image;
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
      {target ? (
        <>
          {target !== active && (
            <p className="mt-0 mb-2 truncate text-[12.5px] text-muted">Cambian la capa “{target.name}”.</p>
          )}
          <div className="grid grid-cols-4 gap-1.5">
            {FILTER_KINDS.map((k) => (
              <Tile
                key={k}
                icon={FILTERS[k].icon}
                onClick={() => {
                  if (target !== active) editor.setActive(target.id);
                  openFilter(k);
                }}
              >
                {FILTERS[k].name}
              </Tile>
            ))}
          </div>
        </>
      ) : (
        <p className="m-0 text-[12.5px] text-muted">
          Los filtros cambian los píxeles de una capa de imagen, y ahora no hay ninguna visible y sin
          bloquear.
        </p>
      )}
    </div>
  );
}
