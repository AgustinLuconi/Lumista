// Utilidades sin dependencias.
export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

export const uid = (prefix = 'o'): string => prefix + Math.random().toString(36).slice(2, 9);

export type Debounced<A extends unknown[]> = ((...args: A) => void) & {
  /** Ejecuta ya la llamada pendiente, si hay una. */
  flush(): void;
  /** Descarta la llamada pendiente. */
  cancel(): void;
};

export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms = 200): Debounced<A> {
  let t: ReturnType<typeof setTimeout> | undefined;
  let pending: A | null = null;
  const d = ((...args: A) => {
    clearTimeout(t);
    pending = args;
    t = setTimeout(() => {
      pending = null;
      fn(...args);
    }, ms);
  }) as Debounced<A>;
  d.flush = () => {
    clearTimeout(t);
    if (!pending) return;
    const args = pending;
    pending = null;
    fn(...args);
  };
  d.cancel = () => {
    clearTimeout(t);
    pending = null;
  };
  return d;
}

export function readFileAsDataURL(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('No se pudo cargar la imagen'));
    i.src = src;
  });
}

/** Crea un canvas 2D del tamaño pedido. */
export function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement, willReadFrequently = false): CanvasRenderingContext2D {
  const g = c.getContext('2d', { willReadFrequently });
  if (!g) throw new Error('El navegador no permite dibujar en canvas');
  return g;
}

/** Copia una imagen o canvas a un canvas nuevo (opcionalmente con otro tamaño). */
export function toCanvas(
  src: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  w?: number,
  h?: number,
): HTMLCanvasElement {
  const sw = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const sh = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  const c = createCanvas(w ?? sw, h ?? sh);
  ctx2d(c).drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Lee un archivo de imagen y lo achica si supera maxSide px. Devuelve dataURL. */
export async function fileToDataURL(file: Blob, maxSide = 4096): Promise<string> {
  const url = await readFileAsDataURL(file);
  const img = await loadImage(url);
  const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  if (s >= 1) return url;
  const c = toCanvas(img, img.naturalWidth * s, img.naturalHeight * s);
  const keepAlpha = file.type === 'image/png' || file.type === 'image/webp';
  return c.toDataURL(keepAlpha ? 'image/png' : 'image/jpeg', 0.92);
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo exportar'))), type, quality),
  );
}

export const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

/** Nombre de archivo seguro. */
export const safeFilename = (name: string, fallback: string): string =>
  (name.trim() || fallback).replace(/[\\/:*?"<>|]+/g, '-');
