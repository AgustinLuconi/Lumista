import { useEffect } from 'react';
import { isPhone, uiActions, useUI } from '@/core/store';

/**
 * Botón "atrás" del celular (y del navegador): cierra el diálogo o el panel abierto en vez de salir de la app.
 * Al abrir algo se agrega una entrada al historial (una sola por vez); "atrás" la consume y cierra lo de arriba.
 * Si se cerró con un botón, la entrada queda: el próximo "atrás" no hace nada visible, y el siguiente sale.
 * Nunca se llama a history.back() por código, para no salir de la app por error.
 */
export function useBackButton(): void {
  useEffect(() => {
    let pending = false;
    const onPop = () => {
      pending = false;
      const s = useUI.getState();
      if (s.dialog) uiActions.closeDialog();
      else if (isPhone() && s.sheet) uiActions.closeSheet();
    };
    addEventListener('popstate', onPop);
    const unsub = useUI.subscribe((s, prev) => {
      const opened = (!!s.dialog && !prev.dialog) || (isPhone() && !!s.sheet && !prev.sheet);
      if (opened && !pending) {
        history.pushState({ lumista: 'overlay' }, '');
        pending = true;
      }
    });
    return () => {
      removeEventListener('popstate', onPop);
      unsub();
    };
  }, []);
}
