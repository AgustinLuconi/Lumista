import { useEffect, useState } from 'react';
import { useEditor } from '@/core/editor';
import { isPhone, uiActions, useUI, type PanelId } from '@/core/store';
import * as tree from '@/core/tree';
import { HistoryPanel } from '@/panels/HistoryPanel';
import { LayersPanel } from '@/panels/LayersPanel';
import { PropsPanel } from '@/panels/PropsPanel';
import { IconButton } from '@/ui/kit';

function usePhone(): boolean {
  const [v, set] = useState(isPhone);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 820px)');
    const f = () => set(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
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
  const phone = usePhone();
  const title = useTitle(sheet);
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
  return (
    <aside className="grid min-h-0 grid-rows-[minmax(0,1.15fr)_40px_minmax(0,1fr)] border-l border-line bg-panel [grid-area:panel]">
      <PropsPanel />
      <div role="tablist" className="flex border-y border-line bg-rail">
        {(['layers', 'history'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => useUI.setState({ tab: id })}
            className="flex-1 text-[13px] font-semibold text-muted aria-selected:border-b-2 aria-selected:border-accent aria-selected:text-ink"
          >
            {TITLES[id]}
          </button>
        ))}
      </div>
      <div className="min-h-0">{tab === 'layers' ? <LayersPanel /> : <HistoryPanel />}</div>
    </aside>
  );
}
