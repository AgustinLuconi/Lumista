import { useState } from 'react';
import { MAX_AREA, MAX_SIDE, newDoc } from '@/core/editor';
import { uiActions } from '@/core/store';
import { openDoc } from '@/files/autosave';
import { Button, Chips, DialogFooter } from '@/ui/kit';
import { NumberField } from './NumberField';

const SIZES: [string, number, number][] = [
  ['Cuadrado', 2048, 2048],
  ['Full HD', 1920, 1080],
  ['Vertical', 1080, 1920],
  ['4K', 3840, 2160],
  ['A4 a 300 ppp', 2480, 3508],
  ['Foto 10 × 15', 1181, 1772],
];

function NewImage({ close }: { close: () => void }) {
  const [w, setW] = useState(2048);
  const [h, setH] = useState(2048);
  const [bg, setBg] = useState<'white' | 'none'>('white');
  const ok = w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_AREA;
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-3 gap-2">
        {SIZES.map(([t, a, b]) => (
          <button
            key={t}
            type="button"
            aria-pressed={w === a && h === b}
            onClick={() => (setW(a), setH(b))}
            className="grid min-h-14 content-center rounded-lg border border-line bg-panel2 px-1 text-[13px] font-semibold aria-pressed:border-accent aria-pressed:bg-accent-soft"
          >
            {t}
            <span className="text-[11px] font-normal text-muted">
              {a} × {b}
            </span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Ancho (px)" value={w} onChange={setW} />
        <NumberField label="Alto (px)" value={h} onChange={setH} />
      </div>
      <Chips
        label="Fondo"
        value={bg}
        onChange={setBg}
        options={[
          ['white', 'Fondo blanco'],
          ['none', 'Transparente'],
        ]}
      />
      {!ok && (
        <p className="m-0 text-[13px] text-err">
          Hasta {MAX_SIDE} px de lado y {Math.round(MAX_AREA / 1e6)} megapíxeles.
        </p>
      )}
      <DialogFooter>
        <Button onClick={close}>Cancelar</Button>
        <Button
          primary
          disabled={!ok}
          onClick={() => {
            close();
            void openDoc(newDoc('Sin título', w, h, bg === 'white' ? '#ffffff' : null));
          }}
        >
          Crear
        </Button>
      </DialogFooter>
    </div>
  );
}

export function openNew(): void {
  let close = () => {};
  close = uiActions.dialog('Imagen nueva', <NewImage close={() => close()} />);
}
