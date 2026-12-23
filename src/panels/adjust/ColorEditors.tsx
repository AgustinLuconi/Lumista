// Controles de luz y color, tono y saturación, blanco y negro, y tablas de color.
import { useState } from 'react';
import { bw } from '@/core/adjust/defaults';
import { autoBasic } from '@/core/adjust/histogram';
import type { BasicAdj, BwAdj, HslAdj, HslShift, HueRange, LutAdj } from '@/core/adjust/types';
import { editor } from '@/core/editor';
import { Button } from '@/ui/kit';
import { useHistogram, useSmall } from './below';
import { AdjSlider } from './controls';
import { signed } from './meta';
import { pickCube } from './pick-cube';
import { PresetStrip } from './Presets';

type Set<A> = (a: A, label: string, key?: string) => void;

type BasicKey = Exclude<keyof BasicAdj, 'kind'>;
const BASIC: readonly { title: string; items: readonly (readonly [BasicKey, string, string?])[] }[] = [
  {
    title: 'Luz',
    items: [
      ['exposure', 'Exposición'],
      ['brightness', 'Brillo'],
      ['contrast', 'Contraste'],
      ['highlights', 'Luces'],
      ['shadows', 'Sombras'],
    ],
  },
  {
    title: 'Color',
    items: [
      ['temperature', 'Temperatura', 'linear-gradient(90deg, #3f7dff, #b9bcc4, #ffae35)'],
      ['tint', 'Tinte', 'linear-gradient(90deg, #35c26a, #b9bcc4, #e052d6)'],
      ['vibrance', 'Intensidad', 'linear-gradient(90deg, #777b84, #7d8aa8, #4a8cf5)'],
      [
        'saturation',
        'Saturación',
        'linear-gradient(90deg, #777b84, #a08a6a 40%, #ff5d5d 60%, #ffd23d 74%, #3ddc6e 87%, #3b8bff)',
      ],
    ],
  },
];

export function BasicEditor({ id, adj, set }: { id: string; adj: BasicAdj; set: Set<BasicAdj> }) {
  const hist = useHistogram(id);
  return (
    <div className="grid gap-1">
      <Button
        block
        icon="sparkle"
        className="min-h-10"
        disabled={!hist}
        onClick={() => {
          if (!hist) return;
          editor.endMerge();
          set(autoBasic(hist), 'Luz y color automático');
        }}
      >
        Automático
      </Button>
      {BASIC.map((g) => (
        <section key={g.title} className="grid gap-0.5">
          <h3 className="mt-2 mb-0 text-xs font-bold text-muted">{g.title}</h3>
          {g.items.map(([k, label, track]) => (
            <AdjSlider
              key={k}
              label={label}
              value={adj[k]}
              format={signed}
              track={track}
              onChange={(v) => set({ ...adj, [k]: v }, label, k)}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

const RANGES: readonly (readonly [HueRange, string, string])[] = [
  ['all', 'Todos', 'conic-gradient(#f44, #fd4, #4d5, #4dd, #46f, #e4e, #f44)'],
  ['reds', 'Rojos', '#ff4d4d'],
  ['yellows', 'Amarillos', '#ffd93d'],
  ['greens', 'Verdes', '#3ecf5a'],
  ['cyans', 'Cianes', '#3fd6dc'],
  ['blues', 'Azules', '#4a74ff'],
  ['magentas', 'Magentas', '#e552e0'],
];

export function HslEditor({ adj, set }: { adj: HslAdj; set: Set<HslAdj> }) {
  const [r, setR] = useState<HueRange>('all');
  const v = adj.ranges[r];
  const put = (p: Partial<HslShift>, label: string, key: string) =>
    set({ ...adj, ranges: { ...adj.ranges, [r]: { ...v, ...p } } }, label, `${r}-${key}`);
  const i = RANGES.findIndex((x) => x[0] === r);
  const base = r === 'all' ? v.h : (i - 1) * 60;
  const hues = Array.from(
    { length: 13 },
    (_, k) => `hsl(${(r === 'all' ? 0 : base) - 180 + k * 30} 85% 58%)`,
  );
  const now = r === 'all' ? v.h : base + v.h;
  return (
    <div className="grid gap-2">
      <div role="group" aria-label="Colores a cambiar" className="grid grid-cols-7 gap-1">
        {RANGES.map(([id, label, color]) => {
          const x = adj.ranges[id];
          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={id === r}
              onClick={() => setR(id)}
              className="relative grid h-11 place-items-center rounded-lg border border-transparent aria-pressed:border-accent aria-pressed:bg-accent-soft"
            >
              <i className="size-6 rounded-full" style={{ background: color }} />
              {(x.h || x.s || x.l) !== 0 && (
                <i className="absolute top-1 right-1 size-1.5 rounded-full bg-white" aria-hidden />
              )}
            </button>
          );
        })}
      </div>
      <p className="m-0 text-[13px] font-semibold">{r === 'all' ? 'Todos los colores' : RANGES[i]![1]}</p>
      <AdjSlider
        label="Tono"
        min={-180}
        max={180}
        value={v.h}
        format={(n) => `${signed(n)}°`}
        track={`linear-gradient(90deg, ${hues.join(',')})`}
        onChange={(h) => put({ h }, 'Tono', 'h')}
      />
      <AdjSlider
        label="Saturación"
        value={v.s}
        format={signed}
        track={
          r === 'all'
            ? 'linear-gradient(90deg, #777b84, #a08a6a 40%, #ff5d5d 60%, #ffd23d 74%, #3ddc6e 87%, #3b8bff)'
            : `linear-gradient(90deg, #808080, hsl(${now} 45% 55%), hsl(${now} 100% 52%))`
        }
        onChange={(s) => put({ s }, 'Saturación', 's')}
      />
      <AdjSlider
        label="Luminosidad"
        value={v.l}
        format={signed}
        track={`linear-gradient(90deg, #000, ${r === 'all' ? '#808080' : `hsl(${now} 75% 50%)`}, #fff)`}
        onChange={(l) => put({ l }, 'Luminosidad', 'l')}
      />
    </div>
  );
}

type BwKey = Exclude<keyof BwAdj, 'kind'>;
const WEIGHTS: readonly (readonly [BwKey, string, string])[] = [
  ['reds', 'Rojos', '#ff4d4d'],
  ['yellows', 'Amarillos', '#ffd93d'],
  ['greens', 'Verdes', '#3ecf5a'],
  ['cyans', 'Cianes', '#3fd6dc'],
  ['blues', 'Azules', '#4a74ff'],
  ['magentas', 'Magentas', '#e552e0'],
];
const BW = bw();

export function BwEditor({ adj, set }: { adj: BwAdj; set: Set<BwAdj> }) {
  return (
    <div className="grid gap-0.5">
      <p className="m-0 mb-1 text-[12.5px] text-muted">Qué tan claro queda cada color al pasar a gris.</p>
      {WEIGHTS.map(([k, label, c]) => (
        <AdjSlider
          key={k}
          label={label}
          min={-100}
          max={200}
          initial={BW[k]}
          value={adj[k]}
          format={signed}
          track={`linear-gradient(90deg, #000, ${c}, #fff)`}
          onChange={(v) => set({ ...adj, [k]: v }, label, k)}
        />
      ))}
    </div>
  );
}

export function LutEditor({
  id,
  adj,
  set,
  replace,
}: {
  id: string;
  adj: LutAdj;
  set: Set<LutAdj>;
  /** Cambia la tabla por otra, con su nombre en la capa. */
  replace: (l: LutAdj) => void;
}) {
  const small = useSmall(id, 200);
  return (
    <div className="grid gap-2.5">
      <p className="m-0 truncate text-[13px] font-semibold">{adj.name}</p>
      <AdjSlider
        label="Intensidad"
        min={0}
        max={100}
        initial={100}
        value={adj.amount}
        format={(v) => `${v} %`}
        onChange={(amount) => set({ ...adj, amount }, 'Intensidad', 'amount')}
      />
      <PresetStrip base={small} value={adj.name} onPick={replace} />
      <Button block icon="cube" className="min-h-10" onClick={() => pickCube(replace)}>
        Cargar otra LUT (.cube)
      </Button>
    </div>
  );
}
