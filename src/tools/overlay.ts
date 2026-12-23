// Dibujos sobre el lienzo que comparten las herramientas.
import { create } from 'zustand';

/** Pide redibujar la capa de guías (cursores, manijas). */
export const useOverlay = create<{ n: number }>(() => ({ n: 0 }));
export const redrawOverlay = (): void => useOverlay.setState((s) => ({ n: s.n + 1 }));

/** Trazo blanco con borde oscuro: se ve sobre cualquier foto. */
export function twoTone(g: CanvasRenderingContext2D, path: () => void, width = 1.2): void {
  g.setLineDash([]);
  g.lineWidth = width + 1.8;
  g.strokeStyle = 'rgba(0,0,0,.55)';
  g.beginPath();
  path();
  g.stroke();
  g.lineWidth = width;
  g.strokeStyle = '#fff';
  g.beginPath();
  path();
  g.stroke();
}

export function drawBrushCursor(g: CanvasRenderingContext2D, x: number, y: number, diameter: number): void {
  twoTone(g, () => g.arc(x, y, Math.max(1.5, diameter / 2), 0, Math.PI * 2));
  if (diameter < 8)
    twoTone(g, () => (g.moveTo(x - 7, y), g.lineTo(x + 7, y), g.moveTo(x, y - 7), g.lineTo(x, y + 7)));
}

export function drawHandle(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: 'corner' | 'side' | 'rotate',
): void {
  g.setLineDash([]);
  g.fillStyle = '#fff';
  g.strokeStyle = '#3b8bff';
  g.lineWidth = 1.5;
  g.shadowColor = 'rgba(0,0,0,.4)';
  g.shadowBlur = 4;
  g.beginPath();
  g.arc(x, y, kind === 'side' ? 5 : kind === 'rotate' ? 9 : 7, 0, Math.PI * 2);
  g.fill();
  g.shadowBlur = 0;
  g.stroke();
  if (kind === 'rotate') {
    g.beginPath();
    g.arc(x, y, 4, -2.4, 1.6);
    g.stroke();
  }
}
