import { useState } from 'react';
import { assetUrl } from '@/core/assets';
import { editor, useEditor } from '@/core/editor';
import { uiActions } from '@/core/store';
import { useView, view } from '@/core/view';
import { closeProject, useSaveState } from '@/files/autosave';
import { chooseFiles } from '@/files/open';
import { Icon, type IconName } from '@/ui/icons';
import { Button, IconButton } from '@/ui/kit';
import { openExport } from './dialogs/ExportDialog';
import { openHelp } from './dialogs/HelpDialog';
import { openNew } from './dialogs/NewDialog';
import { openImageSize } from './dialogs/SizeDialog';
import { InstallButton } from './InstallButton';

const SAVE_TEXT = {
  saved: 'Guardado en este equipo',
  pending: 'Guardando…',
  saving: 'Guardando…',
  error: 'Sin guardar',
};

function MainMenu({ close }: { close: () => void }) {
  const items: [IconName, string, () => void][] = [
    ['home', 'Mis proyectos', () => void closeProject()],
    ['plus', 'Imagen nueva', openNew],
    ['folder', 'Abrir archivo', () => chooseFiles({ asNew: true })],
    ['image', 'Agregar imagen como capa', () => chooseFiles({ asNew: false, multiple: true })],
    ['paste', 'Pegar', () => editor.paste()],
    ['fit', 'Tamaño de la imagen', openImageSize],
    ['rotate', 'Girar la imagen a la derecha', () => editor.transformDoc('cw')],
    ['history', 'Historial de cambios', () => uiActions.openPanel('history')],
    ['download', 'Exportar o guardar como', openExport],
    ['help', 'Atajos y gestos', openHelp],
  ];
  return (
    <div className="grid gap-0.5">
      {items.map(([icon, label, fn]) => (
        <button
          key={label}
          type="button"
          onClick={() => {
            close();
            fn();
          }}
          className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-left text-[15px] hover:bg-panel2"
        >
          <Icon name={icon} />
          {label}
        </button>
      ))}
    </div>
  );
}
function openMenu(): void {
  let close = () => {};
  close = uiActions.dialog('Lumista', <MainMenu close={() => close()} />);
}

function ProjectName({ name }: { name: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSaveState((s) => s.state);
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <input
        aria-label="Nombre del proyecto"
        value={draft ?? name}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null) editor.rename(draft);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(name);
            requestAnimationFrame(() => (e.target as HTMLElement).blur());
          }
        }}
        className="w-full max-w-72 truncate rounded bg-transparent px-1 text-[14px] font-semibold hover:bg-panel2 focus:bg-panel2"
      />
      <span
        className={`px-1 text-[11px] leading-tight ${save === 'error' ? 'text-err' : 'text-muted'}`}
        data-save={save}
      >
        {SAVE_TEXT[save]}
      </span>
    </span>
  );
}

export function TopBar() {
  const doc = useEditor((s) => s.doc);
  const { canUndo, canRedo } = useEditor();
  const z = useView((s) => s.z);
  return (
    <header className="flex items-center gap-1 border-b border-line bg-rail px-2 [grid-area:top]">
      <button
        type="button"
        aria-label="Menú de Lumista"
        title="Menú"
        onClick={openMenu}
        disabled={!doc}
        className="flex h-11 flex-none items-center gap-2 rounded-lg px-1.5 hover:bg-panel2 disabled:hover:bg-transparent"
      >
        <img src={assetUrl('logo.svg')} alt="" className="size-8" />
        <span className="font-display text-[18px] font-bold max-lg:hidden">Lumista</span>
        {doc && <Icon name="menu" className="size-4 text-muted" />}
      </button>
      {doc ? (
        <>
          <ProjectName name={doc.name} />
          <IconButton icon="undo" label="Deshacer" disabled={!canUndo} onClick={() => editor.undo()} />
          <IconButton icon="redo" label="Rehacer" disabled={!canRedo} onClick={() => editor.redo()} />
          <span className="flex items-center max-md:hidden">
            <IconButton icon="zoomOut" label="Alejar" onClick={() => view.zoomOut()} />
            <button
              type="button"
              title="Ver todo"
              onClick={() => view.fit()}
              className="h-9 w-14 rounded-lg text-[13px] tabular-nums hover:bg-panel2"
            >
              {z < 0.1 ? (z * 100).toFixed(1) : Math.round(z * 100)}%
            </button>
            <IconButton icon="zoomIn" label="Acercar" onClick={() => view.zoomIn()} />
          </span>
          <InstallButton />
          <Button primary icon="download" onClick={openExport} title="Exportar">
            <span className="max-md:hidden">Exportar</span>
          </Button>
        </>
      ) : (
        <>
          <span className="flex-1 font-display text-[18px] font-bold lg:hidden">Lumista</span>
          <span className="flex-1 max-lg:hidden" />
          <InstallButton />
          <IconButton icon="help" label="Atajos y gestos" onClick={openHelp} />
        </>
      )}
    </header>
  );
}
