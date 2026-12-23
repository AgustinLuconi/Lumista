// Acciones a mano cuando hay algo seleccionado. En el celular reemplaza a los atajos de teclado.
import { editor, useEditor } from '@/core/editor';
import { fillSelection } from '@/tools/fill';
import { OptButton } from '@/tools/options';
import { invertSel, openEdgeDialog } from '@/tools/select';

export function SelectionBar() {
  const has = useEditor((s) => s.sel !== null);
  if (!has) return null;
  return (
    <div
      data-over-stage
      role="toolbar"
      aria-label="Acciones de la selección"
      className="strip absolute bottom-2.5 left-1/2 flex max-w-[calc(100%-16px)] -translate-x-1/2 animate-pop touch-pan-x items-center rounded-xl border border-line bg-panel/95 px-1 shadow-[0_6px_24px_rgba(0,0,0,.45)]"
    >
      <OptButton icon="copy" label="Copiar" onClick={() => editor.copy()} />
      <OptButton icon="cut" label="Cortar" onClick={() => editor.cut()} />
      <OptButton icon="trash" label="Borrar lo seleccionado" onClick={() => editor.deleteSelected()} />
      <OptButton icon="layerNew" label="Copiar a una capa nueva" onClick={() => editor.toNewLayer()} />
      <OptButton icon="mask" label="Convertir en máscara" onClick={() => editor.addMask()} />
      <OptButton icon="fill" label="Rellenar con el color" onClick={fillSelection} />
      <OptButton icon="invert" label="Invertir selección" onClick={invertSel} />
      <OptButton icon="feather" label="Ajustar el borde" onClick={openEdgeDialog} />
      <OptButton
        icon="deselect"
        label="Deseleccionar"
        onClick={() => editor.setSelection(null, 'Deseleccionar')}
      />
    </div>
  );
}
