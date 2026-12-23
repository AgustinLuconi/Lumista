import { useState } from 'react';
import { editor, MAX_AREA, MAX_SIDE } from '@/core/editor';
import { uiActions } from '@/core/store';
import { nextFrame } from '@/core/util';
import { Button, Chips, DialogFooter } from '@/ui/kit';
import { NumberField } from './NumberField';

type Mode = 'image' | 'canvas';

function Size({ close }: { close: () => void }) {
  const { width, height } = editor.doc;
  const [mode, setMode] = useState<Mode>('image');
  const [w, setW] = useState(width);
  const [h, setH] = useState(height);
  const r = width / height;
  const linked = mode === 'image';
  const ok = w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_AREA;
  const run = async () => {
    close();
    const busy = uiActions.busy('Cambiando el tamaño…');
    await nextFrame().then(nextFrame);
    try {
      if (mode === 'image') editor.resizeImage(w, h);
      else {
        editor.settle();
        editor.crop({ x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h });
      }
    } finally {
      busy.done();
    }
  };
  return (
    <div className="grid gap-4">
      <Chips
        label="Qué cambiar"
        value={mode}
        onChange={(m) => (setMode(m), setW(width), setH(height))}
        options={[
          ['image', 'La imagen'],
          ['canvas', 'Solo el lienzo'],
        ]}
      />
      <p className="m-0 text-[13px] text-muted">
        {linked
          ? 'Agranda o achica todo el contenido, sin deformarlo.'
          : 'Agrega o quita espacio alrededor, sin tocar el contenido.'}{' '}
        Ahora mide {width} × {height}.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label="Ancho (px)"
          value={w}
          onChange={(v) => (setW(v), linked && setH(Math.max(1, Math.round(v / r))))}
        />
        <NumberField
          label="Alto (px)"
          value={h}
          onChange={(v) => (setH(v), linked && setW(Math.max(1, Math.round(v * r))))}
        />
      </div>
      {!ok && (
        <p className="m-0 text-[13px] text-err">
          Hasta {MAX_SIDE} px de lado y {Math.round(MAX_AREA / 1e6)} megapíxeles.
        </p>
      )}
      <DialogFooter>
        <Button onClick={close}>Cancelar</Button>
        <Button primary disabled={!ok || (w === width && h === height)} onClick={() => void run()}>
          Aplicar
        </Button>
      </DialogFooter>
    </div>
  );
}

export function openImageSize(): void {
  let close = () => {};
  close = uiActions.dialog('Tamaño', <Size close={() => close()} />);
}
