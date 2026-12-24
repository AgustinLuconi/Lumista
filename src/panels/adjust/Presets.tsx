import { useEffect, useRef } from 'react';
import { compileAdjustment } from '@/core/adjust/apply';
import { PRESETS, presetLut } from '@/core/adjust/presets';
import type { LutAdj } from '@/core/adjust/types';
import { ctx2d } from '@/core/util';

function Look({ base, name }: { base: HTMLCanvasElement | null; name: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const lut = presetLut(name);
    if (!c || !base || !lut) return;
    c.width = base.width;
    c.height = base.height;
    const img = ctx2d(base, true).getImageData(0, 0, base.width, base.height);
    compileAdjustment(lut)(img.data);
    ctx2d(c).putImageData(img, 0, 0);
  }, [base, name]);
  return <canvas ref={ref} className="size-full object-cover" />;
}

/** Estilos con la foto actual: tira en el celular, cuadrícula donde hay lugar. */
export function PresetStrip({
  base,
  value,
  onPick,
}: {
  base: HTMLCanvasElement | null;
  value?: string;
  onPick: (l: LutAdj) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Estilos"
      className="strip -mx-3 flex gap-2.5 px-3 pt-1 pb-1 phone:landscape:mx-0 phone:landscape:grid phone:landscape:grid-cols-3 phone:landscape:gap-2 phone:landscape:px-0 phone:landscape:after:hidden wide:mx-0 wide:grid wide:grid-cols-3 wide:gap-x-2 wide:overflow-visible wide:px-0 wide:after:hidden"
    >
      {PRESETS.map((name) => (
        <button
          key={name}
          type="button"
          data-preset={name}
          aria-pressed={name === value}
          onClick={() => {
            const lut = presetLut(name);
            if (lut) onPick(lut);
          }}
          className="group w-20 flex-none text-center text-xs font-medium text-muted hover:text-ink aria-pressed:font-bold aria-pressed:text-ink phone:landscape:w-auto wide:w-auto"
        >
          <span className="mb-1.5 block h-20 overflow-hidden rounded-[10px] bg-panel2 ring-accent ring-offset-2 ring-offset-panel group-aria-pressed:ring-2 phone:landscape:h-16 wide:h-16">
            <Look base={base} name={name} />
          </span>
          {name}
        </button>
      ))}
    </div>
  );
}
