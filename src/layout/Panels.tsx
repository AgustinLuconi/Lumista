import { useEffect, useState } from 'react';
import { useEditor } from '@/core/editor';
import { PHONE, SHORT, uiActions, useUI, type PanelId } from '@/core/store';
import * as tree from '@/core/tree';
import { HistoryPanel } from '@/panels/HistoryPanel';
import { LayersPanel } from '@/panels/LayersPanel';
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

/** El panel de propiedades se llama según lo que muestra. */
function useTitle(sheet: PanelId | null): string {
  const text = useEditor((s) => (s.doc ? tree.find(s.doc.layers, s.activeId)?.type === 'text' : false));
  if (!sheet) return '';
  return sheet === 'props' && text ? 'Texto' : TITLES[sheet];
}

const TITLES = { layers: 'Capas', props: 'Ajustes', history: 'Historial' };

export function Panels() {
  const { sheet, tab } = useUI();
  const phone = useMedia(PHONE);
  const short = useMedia(SHORT);
  const title = useTitle(sheet);
  const props = useTitle('props');
  if (phone) {
    if (!sheet) return null;
    return (
      <aside
        aria-label={title}
        data-sheet-open={sheet}
        className="flex h-[min(46dvh,420px)] min-h-0 flex-col border-t border-line bg-panel [grid-area:panel] landscape:h-auto landscape:w-[min(300px,42vw)] landscape:border-t-0 landscape:border-l"
      >
        <div className="flex h-10 flex-none items-center justify-between pr-1 pl-3">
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
    <aside
      className={cx(
        'grid min-h-0 border-l border-line bg-panel [grid-area:panel]',
        short ? 'grid-rows-[40px_minmax(0,1fr)]' : 'grid-rows-[minmax(0,1.15fr)_40px_minmax(0,1fr)]',
      )}
    >
      {!short && <PropsPanel />}
      <div role="tablist" className="flex border-y border-line bg-rail">
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={current === id}
            onClick={() => useUI.setState({ tab: id })}
            className="flex-1 text-[13px] font-semibold text-muted aria-selected:border-b-2 aria-selected:border-accent aria-selected:text-ink"
          >
            {id === 'props' ? props : TITLES[id]}
          </button>
        ))}
      </div>
      <div className="min-h-0">
        {current === 'props' ? <PropsPanel /> : current === 'layers' ? <LayersPanel /> : <HistoryPanel />}
      </div>
    </aside>
  );
}
