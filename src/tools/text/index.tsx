import { editor, useEditor } from '@/core/editor';
import * as tree from '@/core/tree';
import type { TextProps } from '@/core/types';
import { uiActions, useUI } from '@/core/store';
import { controller as mover, pick } from '../move/controller';
import { OptButton, Sep } from '../options';
import { useTools } from '../state';
import type { ToolDef, ToolPoint } from '../types';

/** Pide enfocar el cuadro de texto del panel. */
export const focusText = (): void => {
  uiActions.openPanel('props');
  // Si en ese momento ya se tocó otra cosa, no se le saca el foco.
  const stop = new AbortController();
  window.addEventListener('pointerdown', () => stop.abort(), { capture: true, signal: stop.signal });
  setTimeout(() => {
    if (stop.signal.aborted) return;
    stop.abort();
    const el = document.querySelector<HTMLTextAreaElement>('[data-text-input]');
    el?.focus();
    el?.select();
  }, 60);
};

function addAt(x: number, y: number): void {
  const { doc } = editor;
  const text: TextProps = {
    text: 'Tu texto',
    font: 'Outfit',
    size: Math.max(12, Math.round(Math.min(doc.width, doc.height) * 0.1)),
    weight: 600,
    italic: false,
    color: useTools.getState().fg,
    align: 'center',
    lineHeight: 1.2,
    spacing: 0,
  };
  editor.addText(text, x, y);
  focusText();
}

let start: ToolPoint | null = null;
let moving = false;

function Options() {
  const isText = useEditor((s) => (s.doc ? tree.find(s.doc.layers, s.activeId)?.type === 'text' : false));
  return (
    <>
      <OptButton icon="plus" primary onClick={() => addAt(editor.doc.width / 2, editor.doc.height / 2)}>
        Agregar texto
      </OptButton>
      {isText && (
        <>
          <OptButton icon="edit" onClick={focusText}>
            Editar
          </OptButton>
          <Sep />
          <OptButton icon="duplicate" label="Duplicar" onClick={() => editor.duplicate()} />
          <OptButton icon="trash" label="Eliminar texto" onClick={() => editor.remove()} />
        </>
      )}
      <span className="flex-none text-[13px] text-muted">Tocá la imagen para escribir ahí</span>
    </>
  );
}

/** Tocar escribe o edita; arrastrar un texto lo mueve, con las mismas manijas que Mover. */
export const tool: ToolDef = {
  id: 'text',
  label: 'Texto',
  icon: 'text',
  key: 't',
  Options,
  controller: {
    ...mover,
    activate: undefined,
    down(p) {
      start = p;
      const act = editor.active();
      const hit = pick(p.x, p.y);
      if (hit?.type === 'text' && hit.id !== act?.id) editor.setActive(hit.id);
      moving = editor.active()?.type === 'text';
      if (moving) mover.down!(p);
    },
    move(p) {
      if (moving) mover.move!(p);
    },
    up(p) {
      const s = start;
      start = null;
      const tap = s && Math.hypot(p.sx - s.sx, p.sy - s.sy) < 6;
      if (moving && !tap) return mover.up!(p);
      mover.cancel!();
      if (!tap) return;
      if (pick(p.x, p.y)?.type === 'text') focusText();
      // Con el panel del texto abierto, tocar afuera termina de escribir en vez de sumar otro.
      else if (useUI.getState().sheet) uiActions.closeSheet();
      else addAt(p.x, p.y);
    },
    draw(g) {
      if (editor.active()?.type === 'text') mover.draw!(g);
    },
    cursor: (p) => (editor.active()?.type === 'text' ? mover.cursor!(p) : 'text'),
    key: (e) => (editor.active()?.type === 'text' ? mover.key!(e) : false),
  },
};
