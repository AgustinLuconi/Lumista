// Opciones de las herramientas de retoque. Se recuerdan entre sesiones, menos los orígenes elegidos.
import { create } from 'zustand';
import type { LightKind, ToneRange } from './tone';

export interface Origin {
  x: number;
  y: number;
  docId: string;
}
export type SourceTool = 'clone' | 'heal';

interface RetouchState {
  healAuto: boolean;
  aligned: Record<SourceTool, boolean>;
  allLayers: Record<SourceTool, boolean>;
  light: LightKind;
  range: ToneRange;
  origin: Record<SourceTool, Origin | null>;
  /** El próximo toque elige el origen. */
  arming: SourceTool | null;
}

const KEY = 'lumista-retoque';
const DEFAULTS: RetouchState = {
  healAuto: true,
  aligned: { clone: true, heal: true },
  allLayers: { clone: false, heal: false },
  light: 'dodge',
  range: 'mids',
  origin: { clone: null, heal: null },
  arming: null,
};

function restore(): Partial<RetouchState> {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<RetouchState>;
    return {
      ...s,
      aligned: { ...DEFAULTS.aligned, ...s.aligned },
      allLayers: { ...DEFAULTS.allLayers, ...s.allLayers },
    };
  } catch {
    return {};
  }
}

export const useRetouch = create<RetouchState>(() => ({ ...DEFAULTS, ...restore() }));
useRetouch.subscribe(({ healAuto, aligned, allLayers, light, range }) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ healAuto, aligned, allLayers, light, range }));
  } catch {
    // Sin almacenamiento (modo privado): no se recuerda, nada más.
  }
});
