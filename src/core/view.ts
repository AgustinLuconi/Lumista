// Vista: zoom y desplazamiento. pantalla = documento × z + (tx, ty), en píxeles CSS del escenario.
import { create } from 'zustand';
import type { Matrix } from './types';
import { clamp } from './util';

export interface ViewState {
  z: number;
  tx: number;
  ty: number;
  vw: number;
  vh: number;
}

export const useView = create<ViewState>(() => ({ z: 1, tx: 0, ty: 0, vw: 0, vh: 0 }));

export const MIN_Z = 0.01;
export const MAX_Z = 32;

/** Escala para que entre entero, con aire alrededor. No agranda más allá de 1:1 salvo imágenes muy chicas. */
export function fitScale(w: number, h: number, vw: number, vh: number, pad = 20): number {
  const s = Math.min((vw - pad * 2) / w, (vh - pad * 2) / h);
  return clamp(s, MIN_Z, Math.max(1, Math.min(8, s)));
}

/** Mantiene siempre una parte del documento a la vista. */
export function keepVisible(v: ViewState, w: number, h: number): ViewState {
  const m = Math.min(60, v.vw / 4, v.vh / 4);
  return {
    ...v,
    tx: clamp(v.tx, m - w * v.z, v.vw - m),
    ty: clamp(v.ty, m - h * v.z, v.vh - m),
  };
}

let size: [number, number] = [1, 1];
/** true mientras la vista sigue "ajustada a la pantalla" (al cambiar de tamaño se vuelve a ajustar). */
let fitted = true;

export const view = {
  get state(): ViewState {
    return useView.getState();
  },
  toDoc(sx: number, sy: number): [number, number] {
    const { z, tx, ty } = this.state;
    return [(sx - tx) / z, (sy - ty) / z];
  },
  toScreen(x: number, y: number): [number, number] {
    const { z, tx, ty } = this.state;
    return [x * z + tx, y * z + ty];
  },
  get matrix(): Matrix {
    const { z, tx, ty } = this.state;
    return [z, 0, 0, z, tx, ty];
  },
  setDocSize(w: number, h: number): void {
    if (w === size[0] && h === size[1]) return;
    size = [w, h];
    this.fit();
  },
  resize(vw: number, vh: number): void {
    const o = this.state;
    if (vw === o.vw && vh === o.vh) return;
    useView.setState({ vw, vh });
    if (fitted) this.fit();
    else
      useView.setState(
        keepVisible({ ...o, tx: o.tx + (vw - o.vw) / 2, ty: o.ty + (vh - o.vh) / 2, vw, vh }, ...size),
      );
  },
  fit(): void {
    const { vw, vh } = this.state;
    if (!vw || !vh) return;
    const z = fitScale(size[0], size[1], vw, vh);
    useView.setState({ z, tx: (vw - size[0] * z) / 2, ty: (vh - size[1] * z) / 2 });
    fitted = true;
  },
  /** Cambia el zoom dejando fijo un punto de la pantalla. */
  zoomAt(z: number, sx = useView.getState().vw / 2, sy = useView.getState().vh / 2): void {
    view.pinch(z, sx, sy, sx, sy);
  },
  /** Zoom a z llevando el punto que estaba en (sx, sy) a (nx, ny). */
  pinch(z: number, sx: number, sy: number, nx: number, ny: number): void {
    const o = this.state;
    const k = clamp(z, MIN_Z, MAX_Z);
    const [dx, dy] = this.toDoc(sx, sy);
    fitted = false;
    useView.setState(keepVisible({ ...o, z: k, tx: nx - dx * k, ty: ny - dy * k }, ...size));
  },
  pan(dx: number, dy: number): void {
    const o = this.state;
    fitted = false;
    useView.setState(keepVisible({ ...o, tx: o.tx + dx, ty: o.ty + dy }, ...size));
  },
  zoomIn(): void {
    this.zoomAt(nextStop(this.state.z, 1));
  },
  zoomOut(): void {
    this.zoomAt(nextStop(this.state.z, -1));
  },
};

const STOPS = [
  0.02, 0.03, 0.05, 0.08, 0.12, 0.17, 0.25, 0.33, 0.5, 0.67, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32,
];
export function nextStop(z: number, dir: 1 | -1): number {
  if (dir > 0) return STOPS.find((s) => s > z * 1.02) ?? MAX_Z;
  return [...STOPS].reverse().find((s) => s < z / 1.02) ?? MIN_Z;
}
