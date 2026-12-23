import type { FilterParams } from '@/core/adjust/filters';
import { Icon } from '@/ui/icons';
import { Button } from '@/ui/kit';
import { AdjSlider } from './controls';
import { FILTERS } from './filter-meta';
import { applyFilter, cancelFilter, compareFilter, setFilter, useFilter } from './filter-session';
import { HoldButton } from './HoldButton';

const none = () => {};

/** Controles del filtro que se está probando. */
export function FilterPanel({ params }: { params: FilterParams }) {
  const { computing, rough } = useFilter();
  const { name, icon, controls, initial } = FILTERS[params.kind];
  const values = params as unknown as Readonly<Record<string, number>>;
  const start = initial as unknown as Readonly<Record<string, number>>;
  return (
    <div className="flex min-h-full flex-col p-3" data-filter={params.kind}>
      <div className="mb-1 flex h-10 items-center gap-2">
        <Icon name={icon} />
        <h3 className="m-0 flex-1 truncate text-[15px] font-bold">{name}</h3>
        <span className="text-xs text-muted" role="status" data-computing={computing}>
          {computing ? 'Calculando…' : ''}
        </span>
        <HoldButton label="Ver el original" onHold={compareFilter} />
      </div>
      <div className="grid gap-1">
        {controls.map((c) => (
          <AdjSlider
            key={c.key}
            label={c.label}
            min={c.min}
            max={c.max}
            step={c.step}
            curve={c.curve}
            format={c.format}
            initial={start[c.key]!}
            value={values[c.key]!}
            onChange={(v) => setFilter({ ...params, [c.key]: v } as FilterParams)}
            onCommit={none}
          />
        ))}
        {params.kind === 'grain' && (
          <label className="flex min-h-10 items-center gap-2.5 text-[13px]">
            <input
              type="checkbox"
              className="size-5 accent-accent"
              checked={params.color}
              onChange={(e) => setFilter({ ...params, color: e.target.checked })}
            />
            Grano de color
          </label>
        )}
      </div>
      {rough && (
        <p className="mt-1 mb-0 text-[12.5px] text-muted">
          La foto es grande: se calcula lo que se ve en pantalla. Acercate para ver el detalle.
        </p>
      )}
      <div className="sticky bottom-0 -mx-3 mt-auto -mb-3 grid grid-cols-2 gap-2 bg-panel px-3 pt-2 pb-3">
        <Button className="min-h-10" onClick={cancelFilter}>
          Cancelar
        </Button>
        <Button primary className="min-h-10" onClick={applyFilter}>
          Aplicar
        </Button>
      </div>
    </div>
  );
}
