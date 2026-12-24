import { useEffect, useState } from 'react';
import { PHONE, SHORT, uiActions, useUI, type PanelId } from '@/core/store';
import { HistoryPanel } from '@/panels/HistoryPanel';
import { LayersPanel } from '@/panels/LayersPanel';
import { SECTIONS, useRetouch } from '@/panels/adjust/sections';
import { PropsPanel } from '@/panels/PropsPanel';
import { cx } from '@/ui/cx';
import { IconButton } from '@/ui/kit';

function useMedia(query: string): boolean {
  const [v, set] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const f = () => set(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [query]);
  return v;
}

const TITLES = { layers: 'Capas', props: 'Retoque', history: 'Historial' };

export function Panels() {
  const { sheet, tab } = useUI();
  const phone = useMedia(PHONE);
  const short = useMedia(SHORT);
  const { view, section } = useRetouch();
  if (phone) {
    if (!sheet) return null;
    // El panel de propiedades se llama según lo que muestra.
    const title =
      sheet !== 'props'
        ? TITLES[sheet]
        : view === 'text'
          ? 'Texto'
          : SECTIONS.find(([id]) => id === section)![1];
    // La galería ocupa lo justo: así la foto se ve grande mientras se elige.
    const fits = sheet === 'props' && view === 'gallery';
    return (
      <aside
        aria-label={title}
        data-sheet-open={sheet}
        className={cx(
          'flex min-h-0 flex-col rounded-t-[18px] bg-panel [grid-area:panel] landscape:h-auto landscape:w-[min(300px,42vw)] landscape:rounded-tr-none',
          fits ? 'max-h-[min(46dvh,420px)] landscape:max-h-none' : 'h-[min(46dvh,420px)]',
        )}
      >
        <div className="flex h-10 flex-none items-center justify-between pr-1.5 pl-4">
          <h2 className="m-0 font-display text-[15px] font-bold">{title}</h2>
          <IconButton icon="down" label="Cerrar panel" onClick={() => uiActions.closeSheet()} />
        </div>
        <div className="min-h-0 flex-1">
          {sheet === 'layers' ? <LayersPanel /> : sheet === 'history' ? <HistoryPanel /> : <PropsPanel />}
        </div>
      </aside>
    );
  }
  // Con altura de sobra se ven los ajustes y las capas a la vez; si no, de a uno.
  const tabs: PanelId[] = short ? ['props', 'layers', 'history'] : ['layers', 'history'];
  const current = tabs.includes(tab) ? tab : 'layers';
  return (
    <aside className="flex min-h-0 flex-col gap-3 px-3 pb-3 [grid-area:panel]">
      {!short && (
        <section
          aria-label="Retoque"
          className="flex min-h-0 flex-initial flex-col overflow-hidden rounded-[18px] bg-panel"
        >
          <PropsPanel />
        </section>
      )}
      <section
        className={cx(
          'flex min-h-0 flex-col overflow-hidden rounded-[18px] bg-panel',
          short ? 'flex-1' : 'flex-[1_0_364px]',
        )}
      >
        <div role="tablist" className="flex flex-none gap-1 p-2 pb-0">
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={current === id}
              onClick={() => useUI.setState({ tab: id })}
              className="h-10 rounded-[10px] px-3.5 text-[13.5px] font-semibold text-muted hover:text-ink aria-selected:bg-accent-soft aria-selected:text-ink"
            >
              {id === 'props' && view === 'text' ? 'Texto' : TITLES[id]}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1">
          {current === 'props' ? <PropsPanel /> : current === 'layers' ? <LayersPanel /> : <HistoryPanel />}
        </div>
      </section>
    </aside>
  );
}
