// Herramienta activa, colores y pinceles. Los valores elegidos se recuerdan entre sesiones.
import { create } from 'zustand';
import type { BrushSettings } from '@/core/stroke';

export type BrushId = 'brush' | 'eraser' | 'clone' | 'heal' | 'light' | 'erase-object';

interface ToolsState {
  tool: string;
  fg: string;
  bg: string;
  recent: string[];
  /** Pintando una máscara: ocultar (true) o mostrar. */
  maskHide: boolean;
  brushes: Record<BrushId, BrushSettings>;
}

const DEFAULTS: ToolsState = {
  tool: 'move',
  fg: '#111111',
  bg: '#ffffff',
  recent: ['#111111', '#ffffff', '#e5383b', '#ff9f1c', '#ffd60a', '#2dc653', '#1e96fc', '#7b2cbf'],
  maskHide: true,
  brushes: {
    brush: { size: 40, hardness: 0.7, opacity: 1, flow: 1 },
    eraser: { size: 60, hardness: 0.7, opacity: 1, flow: 1 },
    clone: { size: 80, hardness: 0.4, opacity: 1, flow: 1 },
    heal: { size: 40, hardness: 0.6, opacity: 1, flow: 1 },
    light: { size: 160, hardness: 0, opacity: 0.35, flow: 0.4 },
    'erase-object': { size: 70, hardness: 1, opacity: 1, flow: 1 },
  },
};

const KEY = 'lumista-herramientas';
function restore(): Partial<ToolsState> {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ToolsState>;
    return { ...s, tool: 'move', brushes: { ...DEFAULTS.brushes, ...s.brushes } };
  } catch {
    return {};
  }
}

export const useTools = create<ToolsState>(() => ({ ...DEFAULTS, ...restore() }));
useTools.subscribe((s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Sin almacenamiento (modo privado): no se recuerda, nada más.
  }
});

export const setBrush = (id: BrushId, p: Partial<BrushSettings>): void =>
  useTools.setState((s) => ({ brushes: { ...s.brushes, [id]: { ...s.brushes[id], ...p } } }));

export const setFg = (fg: string): void => useTools.setState({ fg });
/** Al terminar de elegir un color: pasa al frente de los recientes. */
export const rememberColor = (c: string): void =>
  useTools.setState((s) => ({ recent: [c, ...s.recent.filter((x) => x !== c)].slice(0, 12) }));
export const swapColors = (): void => useTools.setState((s) => ({ fg: s.bg, bg: s.fg }));
