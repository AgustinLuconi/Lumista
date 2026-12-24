import { useUI } from '@/core/store';
import { Button } from '@/ui/kit';
import { AdjustEditor } from './adjust/AdjustPanel';
import { FilterPanel } from './adjust/FilterPanel';
import { useFilter } from './adjust/filter-session';
import { Gallery } from './adjust/Gallery';
import { SECTIONS, showSection, useRetouch } from './adjust/sections';
import { TextPanel } from './TextPanel';

/** Pestañas de retoque. En el celular parado están en la barra de abajo. */
function Sections() {
  const { section } = useRetouch();
  return (
    <div
      role="group"
      aria-label="Retoque"
      className="grid flex-none grid-cols-3 gap-1 p-2 pb-1 phone:portrait:hidden"
    >
      {SECTIONS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          data-section={id}
          aria-pressed={section === id}
          onClick={() => showSection(id)}
          className="h-10 rounded-[10px] text-[13.5px] font-semibold text-muted hover:text-ink aria-pressed:bg-accent-soft aria-pressed:text-ink"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Lo que se puede cambiar de la capa activa; con una imagen, lo que se le puede agregar. */
export function PropsPanel() {
  const { layer, view, section } = useRetouch();
  const params = useFilter((s) => s.params);
  return (
    <div className="flex h-full min-h-0 flex-col" data-panel="props">
      {(view === 'gallery' || view === 'editor') && <Sections />}
      <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain">
        {view === 'text' && layer?.type === 'text' ? (
          <TextPanel key={layer.id} layer={layer} />
        ) : view === 'editor' && layer?.type === 'adjust' ? (
          <AdjustEditor key={layer.id} layer={layer} />
        ) : view === 'filter' && params ? (
          <FilterPanel params={params} />
        ) : (
          <Gallery
            section={section}
            header={
              layer?.type === 'adjust' && (
                <Button
                  ghost
                  icon="undo"
                  className="-mt-1 mb-2 -ml-2 min-h-10 !px-2"
                  onClick={() => useUI.setState({ browsing: null })}
                >
                  Volver al ajuste
                </Button>
              )
            }
          />
        )}
      </div>
    </div>
  );
}
