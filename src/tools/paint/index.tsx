import { rgbOrToast } from './pick';
import { useEditor } from '@/core/editor';
import * as tree from '@/core/tree';
import { createBrushTool } from '../brush-tool';
import { BrushSliders, Chip, ColorPick, Sep } from '../options';
import { rememberColor, setFg, useTools } from '../state';
import type { ToolDef } from '../types';

/** Pintando una máscara no se eligen colores: se muestra o se oculta. */
function MaskChips() {
  const hide = useTools((s) => s.maskHide);
  return (
    <>
      <Chip on={hide} onClick={() => useTools.setState({ maskHide: true })}>
        Ocultar
      </Chip>
      <Chip on={!hide} onClick={() => useTools.setState({ maskHide: false })}>
        Mostrar
      </Chip>
    </>
  );
}

function BrushOptions() {
  const mask = useEditor(
    (s) => s.editMask || (s.doc ? tree.find(s.doc.layers, s.activeId)?.type === 'adjust' : false),
  );
  return (
    <>
      {mask && (
        <>
          <MaskChips />
          <Sep />
        </>
      )}
      <BrushSliders id="brush" />
      {!mask && (
        <>
          <Sep />
          <ColorPick />
        </>
      )}
    </>
  );
}

export const brush: ToolDef = {
  id: 'brush',
  label: 'Pincel',
  icon: 'brush',
  key: 'b',
  controller: createBrushTool({
    id: 'brush',
    label: 'Pincel',
    intercept(p) {
      if (!p.alt) return false;
      const c = rgbOrToast(p.x, p.y);
      if (c) setFg(c);
      return true;
    },
    begin(_p, target) {
      const { fg, maskHide } = useTools.getState();
      if (target.isMask) return { kind: 'color', color: maskHide ? '#000000' : '#ffffff' };
      rememberColor(fg);
      return { kind: 'color', color: fg };
    },
  }),
  Options: BrushOptions,
};

export const eraser: ToolDef = {
  id: 'eraser',
  label: 'Borrador',
  icon: 'eraser',
  key: 'e',
  controller: createBrushTool({ id: 'eraser', label: 'Borrador', begin: () => ({ kind: 'erase' }) }),
  Options: () => <BrushSliders id="eraser" />,
};
