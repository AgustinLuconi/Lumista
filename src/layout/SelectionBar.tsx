// Acciones a mano cuando hay algo seleccionado. En el celular reemplaza a los atajos de teclado.
import { editor, useEditor } from '@/core/editor';
import { uiActions } from '@/core/store';
import { fillSelection } from '@/tools/fill';
import { OptButton } from '@/tools/options';
import { invertSel, openEdgeDialog } from '@/tools/select';

const copied = () => uiActions.toast('Copiado. Para pegarlo, tocá Pegar en Mover o en el menú.', 'ok');

export function SelectionBar() {
  const has = useEditor((s) => s.sel !== null);
  if (!has) return null;
  return (
    <div
      data-over-stage
      role="toolbar"
      aria-label="Acciones de la selección"
      className="absolute bottom-2.5 left-1/2 flex max-w-[calc(100%-16px)] -translate-x-1/2 animate-pop items-center overflow-hidden rounded-xl border border-line bg-panel/95 px-1 shadow-[0_6px_24px_rgba(0,0,0,.45)]"
    >
      <OptButton
        icon="close"
        label="Deseleccionar"
        caption="Soltar"
        onClick={() => editor.setSelection(null, 'Deseleccionar')}
      />
      <i className="mx-0.5 h-6 w-px flex-none bg-line" />
      <div className="strip flex min-w-0 touch-pan-x">
        <OptButton icon="copy" label="Copiar" caption="Copiar" onClick={() => editor.copy() && copied()} />
        <OptButton icon="cut" label="Cortar" caption="Cortar" onClick={() => editor.cut() && copied()} />
        <OptButton
          icon="trash"
          label="Borrar lo seleccionado"
          caption="Borrar"
          onClick={() => editor.deleteSelected()}
        />
        <OptButton
          icon="layerNew"
          label="Copiar a una capa nueva"
          caption="A capa"
          onClick={() => editor.toNewLayer()}
        />
        <OptButton
          icon="mask"
          label="Convertir en máscara"
          caption="Máscara"
          onClick={() => editor.addMask()}
        />
        <OptButton icon="invert" label="Invertir selección" caption="Invertir" onClick={invertSel} />
        <OptButton icon="feather" label="Ajustar el borde" caption="Borde" onClick={openEdgeDialog} />
        <OptButton icon="fill" label="Rellenar con el color" caption="Rellenar" onClick={fillSelection} />
      </div>
    </div>
  );
}
