import { useUI } from '@/core/store';
import { useTools } from '@/tools/state';
import { toolById } from '@/tools/registry';
import { cx } from '@/ui/cx';

/** Opciones de la herramienta activa: barra flotante bajo la foto; si no entra, se desliza. */
export function OptionsBar() {
  const sheet = useUI((s) => s.sheet);
  const { id, label, Options } = toolById(useTools((s) => s.tool));
  return (
    // Con key, al cambiar de herramienta la tira vuelve al principio.
    <div
      className={cx(
        'flex justify-center bg-stage [grid-area:options] wide:px-4 wide:pb-4',
        sheet && 'phone:portrait:hidden',
      )}
    >
      <div
        key={id}
        role="toolbar"
        aria-label={`Opciones de ${label}`}
        data-options={id}
        className="strip flex min-h-[52px] items-center gap-1.5 bg-panel px-2.5 phone:w-full wide:min-h-[60px] wide:max-w-full wide:rounded-2xl wide:pl-2 wide:shadow-[0_8px_28px_rgba(0,0,0,.45)] [&>*]:flex-none"
      >
        <Options />
      </div>
    </div>
  );
}
