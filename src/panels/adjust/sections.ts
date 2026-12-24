// Las tres secciones de retoque (Estilos, Ajustes y Filtros) y cuál se ve según la capa activa.
import { useEditor } from '@/core/editor';
import { useUI, type RetouchSection } from '@/core/store';
import * as tree from '@/core/tree';
import type { Layer } from '@/core/types';
import { useFilter } from './filter-session';

export const SECTIONS: readonly (readonly [RetouchSection, string])[] = [
  ['styles', 'Estilos'],
  ['adjust', 'Ajustes'],
  ['filters', 'Filtros'],
];

/** Sección que ocupan los controles de la capa: un estilo es una tabla LUT, y el resto son ajustes. */
const own = (l: Layer | null): RetouchSection | null =>
  l?.type === 'adjust' ? (l.adj.kind === 'lut' ? 'styles' : 'adjust') : l?.type === 'text' ? 'adjust' : null;

export type RetouchView = 'text' | 'editor' | 'filter' | 'gallery';

/** Qué muestra el panel: los controles de la capa activa, el filtro que se prueba o la galería. */
export function useRetouch(): { layer: Layer | null; view: RetouchView; section: RetouchSection } {
  const layer = useEditor((s) => (s.doc ? (tree.find(s.doc.layers, s.activeId) ?? null) : null));
  const filtering = useFilter((s) => s.params !== null);
  const { section, browsing } = useUI();
  const mine = own(layer);
  if (layer && mine && browsing !== layer.id)
    return { layer, view: layer.type === 'text' ? 'text' : 'editor', section: mine };
  return filtering ? { layer, view: 'filter', section: 'filters' } : { layer, view: 'gallery', section };
}

/** Va a una sección. Con un ajuste o un texto elegido, las otras muestran la galería para agregar. */
export function showSection(section: RetouchSection, forceGallery = false): void {
  const { doc, activeId } = useEditor.getState();
  const layer = doc ? (tree.find(doc.layers, activeId) ?? null) : null;
  const mine = own(layer);
  useUI.setState({
    section,
    browsing: layer && mine && (forceGallery || mine !== section) ? layer.id : null,
  });
}
