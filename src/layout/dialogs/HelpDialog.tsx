import type { ReactNode } from 'react';
import { uiActions } from '@/core/store';
import { TOOLS } from '@/tools/registry';
import { Icon } from '@/ui/icons';
import { comboText, SHORTCUTS } from '../shortcuts';

const Row = ({ a, b }: { a: ReactNode; b: string }) => (
  <li className="flex items-center justify-between gap-4 border-b border-line/60 py-1.5">
    <span>{a}</span>
    <kbd className="flex-none rounded-md bg-panel2 px-2 py-0.5 font-sans text-xs whitespace-nowrap">{b}</kbd>
  </li>
);

/** Qué hace cada herramienta, en una línea. */
const WHAT: Record<string, string> = {
  move: 'Mover, agrandar y girar la capa. Tocá un objeto para elegir su capa.',
  select: 'Marcar una parte para cambiar solo esa zona, o quitar el fondo.',
  crop: 'Cortar los bordes, enderezar, girar o reflejar la foto.',
  brush: 'Pintar con color. En una máscara, ocultar o mostrar partes.',
  eraser: 'Borrar partes de la capa.',
  heal: 'Hacer desaparecer granitos, manchas y marcas.',
  clone: 'Copiar una parte de la foto encima de otra.',
  'erase-object': 'Sacar personas o cosas: la IA completa el fondo.',
  light: 'Aclarar, oscurecer o cambiar la intensidad del color a pincel.',
  fill: 'Pintar zonas parecidas o hacer degradados.',
  text: 'Escribir sobre la foto. Tocá un texto para editarlo.',
  hand: 'Moverte por la foto cuando está acercada.',
};

export const openHelp = (): void => {
  const touch = window.matchMedia('(pointer: coarse)').matches;
  uiActions.dialog(
    touch ? 'Cómo se usa' : 'Cómo se usa y atajos',
    <div className="grid gap-4 text-[13.5px]">
      <section>
        <h3 className="m-0 mb-1 text-xs font-bold text-muted">Con los dedos</h3>
        <ul className="m-0 list-none p-0">
          <Row a="Acercar, alejar y mover" b="Dos dedos" />
          <Row a="Deshacer" b="Toque con dos dedos" />
          <Row a="Rehacer" b="Toque con tres dedos" />
          <Row a="Opciones de una capa" b="Dejar apretado" />
        </ul>
      </section>
      <section>
        <h3 className="m-0 mb-1 text-xs font-bold text-muted">Herramientas</h3>
        <ul className="m-0 list-none p-0">
          {TOOLS.map((t) => (
            <li key={t.id} className="flex items-center gap-3 border-b border-line/60 py-2">
              <Icon name={t.icon} />
              <span className="flex-1">
                <b>{t.label}.</b> {WHAT[t.id]}
              </span>
              {!touch && (
                <kbd className="flex-none rounded-md bg-panel2 px-2 py-0.5 font-sans text-xs">
                  {t.key.toUpperCase()}
                </kbd>
              )}
            </li>
          ))}
        </ul>
      </section>
      {!touch && (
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
      )}
    </div>,
  );
};
