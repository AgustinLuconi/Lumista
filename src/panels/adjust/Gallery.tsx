import type { ReactNode } from 'react';
import { defaultAdjustment } from '@/core/adjust/defaults';
import type { LutAdj } from '@/core/adjust/types';
import { editor, useEditor } from '@/core/editor';
import { imageBelow } from '@/core/pixel-edit';
import type { RetouchSection } from '@/core/store';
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
      className="flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-xl bg-panel2 px-1.5 text-center text-xs leading-[1.15] font-medium hover:brightness-125 phone:portrait:w-[92px] phone:portrait:flex-none"
    >
      <Icon name={icon} />
      {children}
    </button>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="mt-0 mb-2.5 text-[12.5px] text-muted">{children}</p>
);

/** Botones grandes: tira en el celular parado, cuadrícula donde hay lugar. */
const Tiles = ({ children }: { children: ReactNode }) => (
  <div className="strip grid grid-cols-3 gap-2 wide:after:hidden phone:landscape:after:hidden phone:portrait:-mx-3 phone:portrait:flex phone:portrait:px-3">
    {children}
  </div>
);

const addLut = (l: LutAdj) => void editor.addAdjustment(l, l.name);

function Styles() {
  const small = useSmall(null, 200);
  return <PresetStrip base={small} onPick={addLut} />;
}

function Adjustments() {
  return (
    <Tiles>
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
    </Tiles>
  );
}

function Filters() {
  const active = useEditor((s) => (s.doc ? tree.find(s.doc.layers, s.activeId) : null));
  const image = useEditor((s) => (s.doc ? imageBelow(s.doc.layers, s.activeId) : null));
  const target = active?.type === 'raster' ? active : image;
  if (!target)
    return (
      <Note>
        Los filtros cambian los píxeles de una capa de imagen, y ahora no hay ninguna visible y sin bloquear.
      </Note>
    );
  return (
    <>
      {target !== active && (
        <p className="mt-0 mb-2 truncate text-[12.5px] text-muted">Cambian la capa “{target.name}”.</p>
      )}
      <Tiles>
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
      </Tiles>
    </>
  );
}

/** Lo que se puede agregar a la foto en cada sección. */
export function Gallery({ section, header }: { section: RetouchSection; header?: ReactNode }) {
  const masked = useEditor((s) => s.sel !== null);
  return (
    <div className="p-3 wide:pt-2" data-adjust-gallery={section}>
      {header}
      {masked && <Note>Se aplica solo en lo seleccionado.</Note>}
      {section === 'styles' ? <Styles /> : section === 'adjust' ? <Adjustments /> : <Filters />}
    </div>
  );
}
