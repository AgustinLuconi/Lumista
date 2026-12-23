import { useEffect, useRef } from 'react';
import { uiActions, useUI, type PanelId } from '@/core/store';
import { selectTool } from '@/tools/select-tool';
import { TOOLS } from '@/tools/registry';
import { useTools } from '@/tools/state';
import { cx } from '@/ui/cx';
import { Icon, type IconName } from '@/ui/icons';

const btn =
  'flex flex-none flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] leading-tight font-medium text-muted hover:bg-panel2 aria-pressed:bg-accent-soft aria-pressed:text-ink';

/** Herramientas: columna en la compu; en el celular, tira al pie con los paneles siempre a mano. */
export function ToolRail() {
  const tool = useTools((s) => s.tool);
  const sheet = useUI((s) => s.sheet);
  const nav = useRef<HTMLDivElement>(null);
  useEffect(() => {
    nav.current
      ?.querySelector(`[data-tool="${tool}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tool]);
  const panel = (id: PanelId, label: string, icon: IconName) => (
    <button
      type="button"
      aria-pressed={sheet === id}
      data-sheet={id}
      onClick={() => uiActions.toggleSheet(id)}
      className={cx(btn, 'h-14 w-15 phone:landscape:h-12')}
    >
      <Icon name={icon} />
      {label}
    </button>
  );
  return (
    <nav className="flex min-h-0 border-line bg-rail [grid-area:rail] phone:border-t wide:flex-col wide:border-r">
      <div
        ref={nav}
        role="toolbar"
        aria-label="Herramientas"
        className="strip flex gap-0.5 p-1 phone:flex-1 wide:flex-col wide:items-center wide:overflow-x-hidden wide:overflow-y-auto"
      >
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            data-tool={t.id}
            aria-pressed={tool === t.id}
            title={`${t.label} (${t.key.toUpperCase()})`}
            onClick={() => selectTool(t.id)}
            className={cx(btn, 'h-14 w-[62px] text-center phone:landscape:h-12 wide:w-[66px]')}
          >
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex flex-none border-l border-line p-1 wide:hidden">
        {panel('props', 'Ajustes', 'adjust')}
        {panel('layers', 'Capas', 'layers')}
      </div>
    </nav>
  );
}
