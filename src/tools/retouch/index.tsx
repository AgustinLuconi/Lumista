// Retoque: corrector, tampón de clonar y luz.
import { createCanvas, ctx2d } from '@/core/util';
import { createBrushTool } from '../brush-tool';
import { BrushSliders, Chip, OptButton, OptSlider, Sep } from '../options';
import { redrawOverlay } from '../overlay';
import { setBrush, useTools } from '../state';
import type { ToolDef } from '../types';
import { controller as healController } from './heal-tool';
import { createOriginTool, hint, imageOnly } from './origin';
import { useRetouch, type SourceTool } from './state';
import { applyLight, type LightKind, type ToneRange } from './tone';

function OriginButton({ id }: { id: SourceTool }) {
  const armed = useRetouch((s) => s.arming === id);
  return (
    <OptButton
      icon="target"
      label="Elegir origen"
      pressed={armed}
      onClick={() => {
        useRetouch.setState({ arming: armed ? null : id });
        if (!armed) hint();
        redrawOverlay();
      }}
    >
      Elegir origen
    </OptButton>
  );
}

function SourceChips({ id, aligned = true }: { id: SourceTool; aligned?: boolean }) {
  const s = useRetouch();
  return (
    <>
      {aligned && (
        <Chip
          on={s.aligned[id]}
          onClick={() => useRetouch.setState({ aligned: { ...s.aligned, [id]: !s.aligned[id] } })}
        >
          Alineado
        </Chip>
      )}
      <Chip
        on={s.allLayers[id]}
        onClick={() => useRetouch.setState({ allLayers: { ...s.allLayers, [id]: !s.allLayers[id] } })}
      >
        Todas las capas
      </Chip>
    </>
  );
}

function CloneOptions() {
  return (
    <>
      <OriginButton id="clone" />
      <Sep />
      <BrushSliders id="clone" />
      <Sep />
      <SourceChips id="clone" />
    </>
  );
}

function HealOptions() {
  const auto = useRetouch((s) => s.healAuto);
  const set = (healAuto: boolean) => {
    useRetouch.setState({ healAuto, arming: null });
    redrawOverlay();
  };
  return (
    <>
      <Chip on={auto} onClick={() => set(true)}>
        Automático
      </Chip>
      <Chip on={!auto} onClick={() => set(false)}>
        Con origen
      </Chip>
      {!auto && <OriginButton id="heal" />}
      <Sep />
      <BrushSliders id="heal" />
      <Sep />
      <SourceChips id="heal" aligned={!auto} />
    </>
  );
}

const KINDS: [LightKind, string][] = [
  ['dodge', 'Aclarar'],
  ['burn', 'Oscurecer'],
  ['saturate', 'Saturar'],
  ['desaturate', 'Desaturar'],
];
const RANGES: [ToneRange, string][] = [
  ['shadows', 'Sombras'],
  ['mids', 'Medios'],
  ['highlights', 'Luces'],
];

function LightOptions() {
  const { light: kind, range } = useRetouch();
  const opacity = useTools((s) => s.brushes.light.opacity);
  return (
    <>
      {KINDS.map(([k, label]) => (
        <Chip key={k} on={kind === k} onClick={() => useRetouch.setState({ light: k })}>
          {label}
        </Chip>
      ))}
      {(kind === 'dodge' || kind === 'burn') && (
        <>
          <Sep />
          {RANGES.map(([r, label]) => (
            <Chip key={r} on={range === r} onClick={() => useRetouch.setState({ range: r })}>
              {label}
            </Chip>
          ))}
        </>
      )}
      <Sep />
      <OptSlider
        label="Intensidad"
        min={0.01}
        max={1}
        value={opacity}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => setBrush('light', { opacity: v })}
      />
      <BrushSliders id="light" fields={['size', 'hardness']} />
    </>
  );
}

export const heal: ToolDef = {
  id: 'heal',
  label: 'Corrector',
  icon: 'heal',
  key: 'j',
  controller: healController,
  Options: HealOptions,
};

export const clone: ToolDef = {
  id: 'clone',
  label: 'Clonar',
  icon: 'stamp',
  key: 's',
  controller: createOriginTool('clone', { label: 'Clonar', enabled: () => true, plain: () => null }),
  Options: CloneOptions,
};

export const light: ToolDef = {
  id: 'light',
  label: 'Luz',
  icon: 'sun',
  key: 'o',
  controller: createBrushTool({
    id: 'light',
    label: 'Luz',
    allowMask: false,
    intercept: imageOnly,
    begin() {
      const { light: kind, range } = useRetouch.getState();
      return {
        kind: 'fill',
        atop: true,
        fill(r, before) {
          const img = ctx2d(before(), true).getImageData(0, 0, r.w, r.h);
          applyLight(img.data, kind, range);
          // Opaco: cuánto se mezcla lo decide el pincel, y la transparencia de la capa no cambia.
          const d = img.data;
          for (let i = 3; i < d.length; i += 4) d[i] = 255;
          const c = createCanvas(r.w, r.h);
          ctx2d(c, true).putImageData(img, 0, 0);
          return c;
        },
      };
    },
    finish: (s) => s.end(KINDS.find(([k]) => k === useRetouch.getState().light)![1]),
  }),
  Options: LightOptions,
};
