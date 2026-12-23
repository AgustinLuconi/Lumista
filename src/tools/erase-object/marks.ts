// La marca de lo que se va a borrar: trazos y selecciones que se acumulan. Se guarda como lista para poder
// deshacer de a uno, y se dibuja en un canvas achicado (con fotos de 40 MP uno entero no entra en un celular).
import { create } from 'zustand';
import type { Selection } from '@/core/selection';
import type { Rect } from '@/core/types';
import { createCanvas, ctx2d } from '@/core/util';

const MAX = 1600;
type Mark = { size: number; pts: [number, number][] } | { sel: Selection };

/** Cuántas marcas hay (para habilitar los botones). */
export const useMarks = create<{ count: number }>(() => ({ count: 0 }));

let list: Mark[] = [];
let canvas: HTMLCanvasElement | null = null;
let k = 1;
let W = 0;
let H = 0;

const sync = () => useMarks.setState({ count: list.length });

/** Lo que queda encerrado por la marca también cuenta: alcanza con rodear el objeto. Modifica `a` (0 = libre). */
export function fillEnclosed(a: Uint8Array, w: number, h: number): boolean {
  const out = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (i: number) => {
    if (a[i] || out[i]) return;
    out[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  let any = false;
  for (let i = 0; i < a.length; i++)
    if (!a[i] && !out[i]) {
      a[i] = 1;
      any = true;
    }
  return any;
}

function segment(m: { size: number; pts: [number, number][] }, from: number): void {
  const g = ctx2d(canvas!, true);
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = Math.max(1, m.size * k);
  g.beginPath();
  const a = m.pts[Math.max(0, from - 1)]!;
  g.moveTo(a[0] * k, a[1] * k);
  // Un toque sin arrastrar también marca un círculo.
  for (const [x, y] of m.pts.slice(Math.max(1, from))) g.lineTo(x * k, y * k);
  if (m.pts.length === 1) g.lineTo(a[0] * k + 0.01, a[1] * k);
  g.stroke();
}

function close(): void {
  const c = canvas!;
  const g = ctx2d(c, true);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const a = new Uint8Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]! > 100 ? 1 : 0;
  if (!fillEnclosed(a, c.width, c.height)) return;
  for (let i = 0; i < a.length; i++) if (a[i]) d.fill(255, i * 4, i * 4 + 4);
  g.putImageData(img, 0, 0);
}

function drawSelection(s: Selection): void {
  const c = canvas!;
  const g = ctx2d(c, true);
  const img = g.getImageData(0, 0, c.width, c.height);
  for (let y = 0; y < c.height; y++) {
    const sy = Math.min(s.h - 1, ((y + 0.5) / k) | 0);
    for (let x = 0; x < c.width; x++)
      if (s.data[sy * s.w + Math.min(s.w - 1, ((x + 0.5) / k) | 0)]! > 100)
        img.data.fill(255, (y * c.width + x) * 4, (y * c.width + x) * 4 + 4);
  }
  g.putImageData(img, 0, 0);
}

export const marks = {
  get canvas(): HTMLCanvasElement | null {
    return list.length ? canvas : null;
  },
  /** Empieza un trazo sobre un documento de w × h. */
  begin(w: number, h: number, size: number, x: number, y: number): void {
    this.prepare(w, h);
    list.push({ size, pts: [[x, y]] });
    segment(list[list.length - 1] as { size: number; pts: [number, number][] }, 0);
    sync();
  },
  to(x: number, y: number): void {
    const m = list[list.length - 1];
    if (!m || 'sel' in m) return;
    m.pts.push([x, y]);
    segment(m, m.pts.length - 1);
  },
  end(): void {
    close();
  },
  addSelection(s: Selection): void {
    this.prepare(s.w, s.h);
    list.push({ sel: s });
    drawSelection(s);
    sync();
  },
  prepare(w: number, h: number): void {
    if (canvas && w === W && h === H && list.length) return;
    this.clear();
    W = w;
    H = h;
    k = Math.min(1, MAX / Math.max(w, h));
    canvas = createCanvas(w * k, h * k);
  },
  /** Saca la última marca. */
  undo(): void {
    list.pop();
    if (!list.length) return this.clear();
    ctx2d(canvas!, true).clearRect(0, 0, canvas!.width, canvas!.height);
    for (const m of list) {
      if ('sel' in m) drawSelection(m.sel);
      else segment(m, 0);
      close();
    }
    sync();
  },
  clear(): void {
    list = [];
    canvas = null;
    sync();
  },
  /** Rectángulo marcado, en píxeles del documento. */
  bounds(): Rect | null {
    if (!canvas || !list.length) return null;
    const { width: w, height: h } = canvas;
    const d = ctx2d(canvas, true).getImageData(0, 0, w, h).data;
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    for (let i = 3, p = 0; i < d.length; i += 4, p++)
      if (d[i]! > 100) {
        const x = p % w;
        const y = (p / w) | 0;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = y;
      }
    if (x1 < 0) return null;
    return { x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k };
  },
  /** La marca (blanco sobre negro) en una zona del documento. */
  mask(r: Rect): HTMLCanvasElement {
    const c = createCanvas(r.w, r.h);
    const g = ctx2d(c, true);
    g.fillStyle = '#000';
    g.fillRect(0, 0, r.w, r.h);
    if (canvas) g.drawImage(canvas, -r.x, -r.y, W, H);
    return c;
  },
};
