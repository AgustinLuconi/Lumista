// Atajos de teclado: una tabla para ejecutarlos y para mostrarlos en la ayuda.
export interface Combo {
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}
export type Action =
  | 'undo'
  | 'redo'
  | 'copy'
  | 'copyMerged'
  | 'cut'
  | 'paste'
  | 'selectAll'
  | 'deselect'
  | 'invert'
  | 'delete'
  | 'duplicate'
  | 'group'
  | 'ungroup'
  | 'mergeDown'
  | 'newLayer'
  | 'fill'
  | 'zoomIn'
  | 'zoomOut'
  | 'fit'
  | 'actual'
  | 'layerUp'
  | 'layerDown'
  | 'export'
  | 'open'
  | 'swap'
  | 'defaults'
  | 'help';

export const SHORTCUTS: readonly { action: Action; combos: readonly Combo[]; label: string }[] = [
  { action: 'undo', combos: [{ key: 'z', ctrl: true }], label: 'Deshacer' },
  {
    action: 'redo',
    combos: [
      { key: 'z', ctrl: true, shift: true },
      { key: 'y', ctrl: true },
    ],
    label: 'Rehacer',
  },
  { action: 'copy', combos: [{ key: 'c', ctrl: true }], label: 'Copiar' },
  { action: 'copyMerged', combos: [{ key: 'c', ctrl: true, shift: true }], label: 'Copiar todo lo visible' },
  { action: 'cut', combos: [{ key: 'x', ctrl: true }], label: 'Cortar' },
  { action: 'paste', combos: [{ key: 'v', ctrl: true }], label: 'Pegar' },
  { action: 'selectAll', combos: [{ key: 'a', ctrl: true }], label: 'Seleccionar todo' },
  { action: 'deselect', combos: [{ key: 'd', ctrl: true }, { key: 'Escape' }], label: 'Deseleccionar' },
  { action: 'invert', combos: [{ key: 'i', ctrl: true, shift: true }], label: 'Invertir selección' },
  {
    action: 'delete',
    combos: [{ key: 'Delete' }, { key: 'Backspace' }],
    label: 'Borrar lo seleccionado o la capa',
  },
  {
    action: 'duplicate',
    combos: [{ key: 'j', ctrl: true }],
    label: 'Duplicar capa o copiar la selección a una nueva',
  },
  { action: 'group', combos: [{ key: 'g', ctrl: true }], label: 'Agrupar' },
  { action: 'ungroup', combos: [{ key: 'g', ctrl: true, shift: true }], label: 'Desagrupar' },
  { action: 'mergeDown', combos: [{ key: 'e', ctrl: true }], label: 'Combinar con la de abajo' },
  { action: 'newLayer', combos: [{ key: 'n', shift: true }], label: 'Capa nueva' },
  { action: 'layerUp', combos: [{ key: ']', ctrl: true }], label: 'Subir la capa' },
  { action: 'layerDown', combos: [{ key: '[', ctrl: true }], label: 'Bajar la capa' },
  {
    action: 'fill',
    combos: [
      { key: 'Backspace', alt: true },
      { key: 'Delete', alt: true },
    ],
    label: 'Rellenar con el color',
  },
  {
    action: 'swap',
    combos: [{ key: 'x' }],
    label: 'Intercambiar colores, o mostrar y ocultar en una máscara',
  },
  { action: 'defaults', combos: [{ key: 'd' }], label: 'Colores negro y blanco' },
  {
    action: 'zoomIn',
    combos: [{ key: '+', ctrl: true }, { key: '=', ctrl: true }, { key: '+' }],
    label: 'Acercar',
  },
  { action: 'zoomOut', combos: [{ key: '-', ctrl: true }, { key: '-' }], label: 'Alejar' },
  { action: 'fit', combos: [{ key: '0', ctrl: true }], label: 'Ver todo' },
  { action: 'actual', combos: [{ key: '1', ctrl: true }], label: 'Tamaño real' },
  {
    action: 'export',
    combos: [
      { key: 's', ctrl: true },
      { key: 'e', ctrl: true, shift: true },
    ],
    label: 'Exportar',
  },
  { action: 'open', combos: [{ key: 'o', ctrl: true }], label: 'Abrir archivo' },
  { action: 'help', combos: [{ key: '?' }], label: 'Esta ayuda' },
];

export function matchShortcut(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
): Action | null {
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  for (const s of SHORTCUTS)
    for (const c of s.combos) {
      if (c.key !== key || !!c.ctrl !== ctrl || !!c.alt !== e.altKey) continue;
      // Los signos ya dependen de Shift según el teclado; para letras y teclas con nombre sí se compara.
      const symbol = key.length === 1 && !/[a-z]/.test(key);
      if (symbol || !!c.shift === e.shiftKey) return s.action;
    }
  return null;
}

export function comboText(c: Combo): string {
  const names: Record<string, string> = { Escape: 'Esc', Delete: 'Supr', Backspace: 'Retroceso' };
  return [c.ctrl && 'Ctrl', c.alt && 'Alt', c.shift && 'Shift', names[c.key] ?? c.key.toUpperCase()]
    .filter(Boolean)
    .join(' + ');
}
