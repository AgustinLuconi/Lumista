import { useEffect } from 'react';
import { editor } from '@/core/editor';
import { useUI } from '@/core/store';
import * as tree from '@/core/tree';
import { view } from '@/core/view';
import { chooseFiles, openFiles } from '@/files/open';
import { fillSelection } from '@/tools/fill';
import { ALL_TOOLS, toolById } from '@/tools/registry';
import { invertSel } from '@/tools/select';
import { selectTool } from '@/tools/select-tool';
import { swapColors, useTools } from '@/tools/state';
import { openExport } from './dialogs/ExportDialog';
import { openHelp } from './dialogs/HelpDialog';
import { matchShortcut, type Action } from './shortcuts';

const RUN: Record<Action, () => void> = {
  undo: () => editor.undo(),
  redo: () => editor.redo(),
  copy: () => void editor.copy(),
  copyMerged: () => void editor.copy(true),
  cut: () => editor.cut(),
  // Pegar lo resuelve el evento "paste": puede traer una imagen de otra app.
  paste: () => {},
  selectAll: () => editor.selectAll(),
  deselect: () => editor.setSelection(null, 'Deseleccionar'),
  invert: invertSel,
  delete: () => editor.deleteSelected(),
  duplicate: () => (editor.state.sel ? editor.toNewLayer() : editor.duplicate()),
  group: () => editor.group(),
  ungroup: () => editor.ungroup(),
  mergeDown: () => editor.mergeDown(),
  newLayer: () => editor.addEmpty(),
  layerUp: () => editor.state.activeId && editor.nudgeOrder(editor.state.activeId, 1),
  layerDown: () => editor.state.activeId && editor.nudgeOrder(editor.state.activeId, -1),
  fill: fillSelection,
  swap: () => {
    const { editMask, doc, activeId } = editor.state;
    const mask = editMask || (doc && tree.find(doc.layers, activeId)?.type === 'adjust');
    if (mask) useTools.setState((s) => ({ maskHide: !s.maskHide }));
    else swapColors();
  },
  defaults: () => useTools.setState({ fg: '#000000', bg: '#ffffff' }),
  zoomIn: () => view.zoomIn(),
  zoomOut: () => view.zoomOut(),
  fit: () => view.fit(),
  actual: () => view.zoomAt(1),
  export: openExport,
  open: () => chooseFiles({ asNew: true }),
  help: openHelp,
};

const typing = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (t.isContentEditable ||
    t.matches('textarea,select') ||
    (t.matches('input') && (t as HTMLInputElement).type !== 'range'));

export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUI.getState();
      if (ui.dialog || ui.busy || typing(e.target)) return;
      if (!editor.hasDoc) {
        if (matchShortcut(e) === 'open') {
          e.preventDefault();
          RUN.open();
        }
        return;
      }
      const onSlider = e.target instanceof HTMLInputElement && e.key.startsWith('Arrow');
      if (onSlider) return;
      const tool = toolById(useTools.getState().tool);
      if (tool.controller.key?.(e)) return e.preventDefault();
      const a = matchShortcut(e);
      if (a) {
        if (a === 'paste') return;
        e.preventDefault();
        return RUN[a]();
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = ALL_TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t) {
        e.preventDefault();
        selectTool(t.id);
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e.target) || useUI.getState().dialog) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        void openFiles(files);
      } else if (editor.hasDoc && editor.hasClipboard) {
        e.preventDefault();
        editor.paste();
      }
    };
    const onDrag = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void openFiles(files);
    };
    addEventListener('keydown', onKey);
    addEventListener('paste', onPaste);
    addEventListener('dragover', onDrag);
    addEventListener('drop', onDrop);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('paste', onPaste);
      removeEventListener('dragover', onDrag);
      removeEventListener('drop', onDrop);
    };
  }, []);
}
