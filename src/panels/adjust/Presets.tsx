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

/** Tira de estilos con la foto actual. */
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
    <div role="group" aria-label="Estilos" className="strip -mx-3 flex gap-2 px-3 pb-1">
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
          className="group w-[72px] flex-none text-center text-[11.5px] font-semibold text-muted aria-pressed:text-ink"
        >
          <span className="mb-1 block h-[72px] overflow-hidden rounded-[10px] border-2 border-transparent bg-panel2 group-aria-pressed:border-accent">
            <Look base={base} name={name} />
          </span>
          {name}
        </button>
      ))}
    </div>
  );
}
