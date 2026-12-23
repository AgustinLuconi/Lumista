import { useTools } from '@/tools/state';
import { toolById } from '@/tools/registry';

/** Opciones de la herramienta activa: siempre una fila; si no entra, se desliza. */
export function OptionsBar() {
  const { id, label, Options } = toolById(useTools((s) => s.tool));
  return (
    // Con key, al cambiar de herramienta la tira vuelve al principio.
    <div
      key={id}
      role="toolbar"
      aria-label={`Opciones de ${label}`}
      data-options={id}
      className="strip flex min-h-[52px] items-center gap-1.5 border-b border-line bg-panel px-2.5 [grid-area:options] max-md:border-t max-md:border-b-0 [&>*]:flex-none"
    >
      <Options />
    </div>
  );
}
