import { useEffect, useRef } from 'react';
import { uiActions, useUI, type RetouchSection } from '@/core/store';
import { showSection, useRetouch } from '@/panels/adjust/sections';
import { selectTool } from '@/tools/select-tool';
import { GROUP_STARTS, TOOLS } from '@/tools/registry';
import { useTools } from '@/tools/state';
import { cx } from '@/ui/cx';
import { Icon, type IconName } from '@/ui/icons';

const toolBtn =
  'flex h-14 w-[70px] flex-none flex-col items-center justify-center gap-1 rounded-xl text-center text-[12px] leading-[1.1] font-medium text-ink/80 hover:bg-panel2 aria-pressed:bg-accent aria-pressed:font-bold aria-pressed:text-on-accent phone:landscape:h-12';
const navBtn =
  'flex h-14 flex-1 flex-col items-center justify-center gap-1 text-[12px] leading-none font-medium text-muted aria-pressed:font-bold aria-pressed:text-accent phone:landscape:h-12 phone:landscape:w-15 phone:landscape:flex-none';

/** Secciones del celular. Acostado, Estilos y Filtros son pestañas del panel y entran las herramientas. */
function PhoneNav() {
  const sheet = useUI((s) => s.sheet);
  const { section } = useRetouch();
  const item = (id: string, label: string, icon: IconName, on: boolean, go: () => void, upright = false) => (
    <button
      type="button"
      data-sheet={id}
      aria-pressed={on}
      onClick={go}
      className={cx(navBtn, upright && 'phone:landscape:hidden')}
    >
      <Icon name={icon} />
      {label}
    </button>
  );
  const retouch = (id: RetouchSection, label: string, icon: IconName) => {
    const on = sheet === 'props' && section === id;
    return item(
      id === 'adjust' ? 'props' : id,
      label,
      icon,
      on,
      () => {
        if (on) return uiActions.closeSheet();
        showSection(id);
        uiActions.openPanel('props');
      },
      id !== 'adjust',
    );
  };
  return (
    <div className="flex flex-none border-line px-1 pb-1 wide:hidden phone:portrait:border-t phone:landscape:border-l phone:landscape:p-1">
      {item('edit', 'Editar', 'brush', !sheet, () => uiActions.closeSheet(), true)}
      {retouch('styles', 'Estilos', 'sparkle')}
      {retouch('adjust', 'Ajustes', 'adjust')}
      {retouch('filters', 'Filtros', 'feather')}
      {item('layers', 'Capas', 'layers', sheet === 'layers', () => uiActions.toggleSheet('layers'))}
    </div>
  );
}

/** Herramientas: columna en la compu; en el celular, tira al pie con las secciones siempre a mano. */
export function ToolRail() {
  const tool = useTools((s) => s.tool);
  const sheet = useUI((s) => s.sheet);
  const nav = useRef<HTMLDivElement>(null);
  useEffect(() => {
    nav.current
      ?.querySelector(`[data-tool="${tool}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tool, sheet]);
  return (
    <nav className="flex min-h-0 [grid-area:rail] phone:bg-panel phone:portrait:flex-col wide:flex-col">
      <div
        ref={nav}
        role="toolbar"
        aria-label="Herramientas"
        className={cx(
          'strip flex gap-0.5 p-1 phone:landscape:flex-1 wide:flex-col wide:items-center wide:overflow-x-hidden wide:overflow-y-auto wide:pt-0',
          sheet && 'phone:portrait:hidden',
        )}
      >
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            data-tool={t.id}
            aria-pressed={tool === t.id}
            title={`${t.label} (${t.key.toUpperCase()})`}
            onClick={() => selectTool(t.id)}
            className={cx(toolBtn, GROUP_STARTS.has(t.id) && 'wide:mt-3')}
          >
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
      </div>
      <PhoneNav />
    </nav>
  );
}
