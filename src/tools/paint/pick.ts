import { uiActions } from '@/core/store';
import { colorAt } from '../sample';

export function rgbOrToast(x: number, y: number): string | null {
  const c = colorAt(x, y);
  if (!c) uiActions.toast('Ahí no hay color: es transparente');
  return c;
}
