import { useEditor } from '@/core/editor';
import * as tree from '@/core/tree';
import { AdjustEditor, AdjustGallery } from './adjust/AdjustPanel';
import { TextPanel } from './TextPanel';

/** Lo que se puede cambiar de la capa activa; con una imagen, los ajustes para agregar. */
export function PropsPanel() {
  const layer = useEditor((s) => (s.doc ? tree.find(s.doc.layers, s.activeId) : null));
  return (
    <div className="h-full overflow-y-auto overscroll-contain" data-panel="props">
      {layer?.type === 'text' ? (
        <TextPanel key={layer.id} layer={layer} />
      ) : layer?.type === 'adjust' ? (
        <AdjustEditor key={layer.id} layer={layer} />
      ) : (
        <AdjustGallery />
      )}
    </div>
  );
}
