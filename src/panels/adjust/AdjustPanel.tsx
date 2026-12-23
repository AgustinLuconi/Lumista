// PROVISORIO: lo completa la pieza "Ajustes".
import type { AdjustLayer } from '@/core/types';

/** Controles de la capa de ajuste activa. */
export function AdjustEditor({ layer }: { layer: AdjustLayer }) {
  return <p className="p-3">{layer.name}</p>;
}
/** Galería para agregar ajustes y filtros. */
export function AdjustGallery() {
  return <p className="p-3 text-muted">Ajustes</p>;
}
