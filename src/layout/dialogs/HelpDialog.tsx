import type { ReactNode } from 'react';
import { uiActions } from '@/core/store';
import { TOOLS } from '@/tools/registry';
import { comboText, SHORTCUTS } from '../shortcuts';

const Row = ({ a, b }: { a: ReactNode; b: string }) => (
  <li className="flex items-center justify-between gap-4 border-b border-line/60 py-1.5">
    <span>{a}</span>
    <kbd className="flex-none rounded-md bg-panel2 px-2 py-0.5 font-sans text-xs whitespace-nowrap">{b}</kbd>
  </li>
);

export const openHelp = (): void => {
  uiActions.dialog(
    'Atajos y gestos',
    <div className="grid gap-4 text-[13.5px]">
      <section>
        <h3 className="m-0 mb-1 text-xs font-bold text-muted">Con los dedos</h3>
        <ul className="m-0 list-none p-0">
          <Row a="Acercar, alejar y mover" b="Dos dedos" />
          <Row a="Deshacer" b="Toque con dos dedos" />
          <Row a="Rehacer" b="Toque con tres dedos" />
        </ul>
      </section>
      <section>
        <h3 className="m-0 mb-1 text-xs font-bold text-muted">Herramientas</h3>
        <ul className="m-0 grid list-none grid-cols-2 gap-x-6 p-0 max-md:grid-cols-1">
          {TOOLS.map((t) => (
            <Row key={t.id} a={t.label} b={t.key.toUpperCase()} />
          ))}
        </ul>
      </section>
      <section>
        <h3 className="m-0 mb-1 text-xs font-bold text-muted">Teclado</h3>
        <ul className="m-0 list-none p-0">
          <Row a="Tamaño del pincel" b="[  y  ]" />
          <Row a="Mover la vista" b="Espacio y arrastrar" />
          <Row a="Sumar o restar al seleccionar" b="Shift  /  Alt" />
          {SHORTCUTS.map((s) => (
            <Row key={s.action} a={s.label} b={comboText(s.combos[0]!)} />
          ))}
        </ul>
      </section>
    </div>,
  );
};
