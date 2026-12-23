import { describe, expect, it } from 'vitest';
import { uiActions, useUI } from './store';

describe('pantalla de espera', () => {
  it('con dos tareas a la vez, se cierra recién cuando terminan las dos', () => {
    const a = uiActions.busy('Quitando fondo…');
    const b = uiActions.busy('Abriendo imagen…');
    expect(useUI.getState().busy?.label).toBe('Abriendo imagen…');
    b.done();
    expect(useUI.getState().busy?.label).toBe('Quitando fondo…');
    a.update(0.5);
    expect(useUI.getState().busy?.progress).toBe(0.5);
    b.done();
    expect(useUI.getState().busy).not.toBeNull();
    a.done();
    expect(useUI.getState().busy).toBeNull();
  });
});
