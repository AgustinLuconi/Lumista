import { describe, expect, it, vi } from 'vitest';
import { clamp, debounce, safeFilename } from './util';

describe('util', () => {
  it('clamp limita el valor', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
  });
  it('safeFilename quita caracteres inválidos', () => {
    expect(safeFilename('mi/diseño:1', 'x')).toBe('mi-diseño-1');
    expect(safeFilename('   ', 'lumista')).toBe('lumista');
  });

  it('debounce junta llamadas y flush ejecuta la pendiente al instante', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 100);
    d(1);
    d(2);
    expect(fn).not.toHaveBeenCalled();
    d.flush();
    expect(fn).toHaveBeenCalledExactlyOnceWith(2);
    vi.advanceTimersByTime(200);
    expect(fn).toHaveBeenCalledTimes(1);
    d.flush();
    expect(fn).toHaveBeenCalledTimes(1);
    d(3);
    d.cancel();
    vi.advanceTimersByTime(200);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
