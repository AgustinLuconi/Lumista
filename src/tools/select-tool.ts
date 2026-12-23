import { editor } from '@/core/editor';
import { uiActions } from '@/core/store';
import { toolById } from './registry';
import { useTools } from './state';

/** Cambia de herramienta cerrando lo que haya a medio hacer. */
export function selectTool(id: string): void {
  const from = useTools.getState().tool;
  if (from === id) return;
  editor.settle();
  useTools.setState({ tool: id });
}

// El cambio puede venir de cualquier lado (cuentagotas, atajos): activar y desactivar pasa acá, una sola vez.
useTools.subscribe((s, p) => {
  if (s.tool === p.tool) return;
  uiActions.clearHints();
  toolById(p.tool).controller.deactivate?.();
  if (editor.hasDoc) toolById(s.tool).controller.activate?.();
});
