import { describe, expect, it } from 'vitest';
import { matchShortcut } from './shortcuts';

const k = (key: string, m: Partial<KeyboardEvent> = {}) =>
  matchShortcut({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });

describe('atajos', () => {
  it('distingue deshacer de rehacer', () => {
    expect(k('z', { ctrlKey: true })).toBe('undo');
    expect(k('Z', { ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(k('z', { metaKey: true })).toBe('undo');
  });
  it('los signos funcionan aunque el teclado pida Shift', () => {
    expect(k('?', { shiftKey: true })).toBe('help');
    expect(k('+', { ctrlKey: true, shiftKey: true })).toBe('zoomIn');
  });
  it('una letra sola no dispara un atajo con Ctrl', () => {
    expect(k('c')).toBeNull();
    expect(k('n')).toBeNull();
    expect(k('N', { shiftKey: true })).toBe('newLayer');
  });
});
