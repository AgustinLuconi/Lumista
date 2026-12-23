import { parseCube } from '@/core/adjust/lut';
import type { LutAdj } from '@/core/adjust/types';
import { uiActions } from '@/core/store';
import { UserFacingError, userMessage } from '@/lib/ai/errors';

async function load(f: File): Promise<LutAdj> {
  if (f.size > 40e6) throw new UserFacingError('El archivo es demasiado grande para ser una tabla .cube.');
  return parseCube(await f.text(), f.name.replace(/\.[^.]*$/, ''));
}

/** Pide un archivo .cube. El celular no conoce esa extensión: se acepta cualquiera y se revisa el contenido. */
export function pickCube(onLut: (l: LutAdj) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.hidden = true;
  input.addEventListener('cancel', () => input.remove());
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.remove();
    if (f)
      void load(f).then(onLut, (err: unknown) =>
        uiActions.toast(userMessage(err, 'No se pudo leer el archivo.'), 'err'),
      );
  });
  document.body.append(input);
  input.click();
}
