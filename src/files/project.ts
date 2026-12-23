// Convierte un documento en JSON + imágenes PNG y al revés. Lo usan el autoguardado y el archivo .lumista.
import { Bitmap } from '@/core/bitmap';
import type { Adjustment } from '@/core/adjust/types';
import type { Doc, Layer } from '@/core/types';
import * as tree from '@/core/tree';
import { canvasToBlob, createCanvas, ctx2d } from '@/core/util';

export const FORMAT_VERSION = 1;

type Json = Record<string, unknown>;

/** Clave de una imagen: cambia cuando cambian sus píxeles, así se sabe si ya está guardada. */
export const bitmapKey = (b: Bitmap): string => `${b.id}.${b.rev}`;

export function bitmapsOf(doc: Doc): Map<string, Bitmap> {
  const out = new Map<string, Bitmap>();
  for (const l of tree.walk(doc.layers)) {
    if (l.type === 'raster') out.set(bitmapKey(l.bmp), l.bmp);
    if (l.mask) out.set(bitmapKey(l.mask.bmp), l.mask.bmp);
  }
  return out;
}

export function toJson(doc: Doc): string {
  const layer = (l: Layer): Json => {
    const mask = l.mask ? { ...l.mask, bmp: bitmapKey(l.mask.bmp) } : null;
    if (l.type === 'raster') return { ...l, mask, bmp: bitmapKey(l.bmp) };
    if (l.type === 'group') return { ...l, mask, children: l.children.map(layer) };
    if (l.type === 'adjust' && l.adj.kind === 'lut')
      return { ...l, mask, adj: { ...l.adj, data: [...l.adj.data].map((v) => Math.round(v * 65535)) } };
    return { ...l, mask };
  };
  return JSON.stringify({ app: 'lumista', version: FORMAT_VERSION, ...doc, layers: doc.layers.map(layer) });
}

export async function blobToBitmap(b: Blob): Promise<Bitmap> {
  const img = await createImageBitmap(b);
  const c = createCanvas(img.width, img.height);
  ctx2d(c, true).drawImage(img, 0, 0);
  img.close();
  return new Bitmap(c);
}

/** Rearma el documento. Si falta una imagen, esa capa queda vacía en vez de perder todo. */
export async function fromJson(json: string, images: ReadonlyMap<string, Blob>): Promise<Doc> {
  const raw = JSON.parse(json) as Json & { version?: number; layers: Json[] };
  if ((raw.version ?? 1) > FORMAT_VERSION) throw new Error('version');
  const loaded = new Map<string, Bitmap>();
  await Promise.all(
    [...images].map(async ([k, b]) => {
      try {
        loaded.set(k, await blobToBitmap(b));
      } catch (e) {
        console.error('Imagen dañada en el proyecto', k, e);
      }
    }),
  );
  const get = (k: unknown) => loaded.get(k as string) ?? new Bitmap([1, 1]);
  const layer = (l: Json): Layer => {
    const m = l.mask as Json | null;
    const mask = m ? { ...m, bmp: get(m.bmp) } : null;
    const n = { ...l, mask } as Json;
    if (l.type === 'raster') n.bmp = get(l.bmp);
    if (l.type === 'group') n.children = (l.children as Json[]).map(layer);
    if (l.type === 'adjust') {
      const adj = l.adj as Adjustment;
      if (adj.kind === 'lut') n.adj = { ...adj, data: Float32Array.from(adj.data, (v) => v / 65535) };
    }
    return n as unknown as Layer;
  };
  return {
    id: raw.id as string,
    name: raw.name as string,
    width: raw.width as number,
    height: raw.height as number,
    layers: raw.layers.map(layer),
  };
}

/** PNG de una capa. Se codifica en un worker para no trabar la pantalla; si no se puede, acá mismo. */
export async function encodePng(b: Bitmap): Promise<Blob> {
  const w = encoder();
  if (!w) return canvasToBlob(b.canvas);
  const img = await createImageBitmap(b.canvas);
  try {
    return await w(img);
  } catch {
    return canvasToBlob(b.canvas);
  }
}

type Encode = (img: ImageBitmap) => Promise<Blob>;
let enc: Encode | null | undefined;
function encoder(): Encode | null {
  if (enc !== undefined) return enc;
  try {
    if (!('OffscreenCanvas' in globalThis)) return (enc = null);
    const w = new Worker(new URL('../workers/encode.worker.ts', import.meta.url), { type: 'module' });
    let seq = 0;
    const waiting = new Map<number, { ok: (b: Blob) => void; no: (e: unknown) => void }>();
    w.onmessage = (e: MessageEvent<{ id: number; blob?: Blob }>) => {
      const p = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.blob) p?.ok(e.data.blob);
      else p?.no(new Error('encode'));
    };
    w.onerror = () => {
      enc = null;
      for (const p of waiting.values()) p.no(new Error('worker'));
      waiting.clear();
    };
    return (enc = (img) =>
      new Promise((ok, no) => {
        waiting.set(++seq, { ok, no });
        w.postMessage({ id: seq, img }, [img]);
      }));
  } catch {
    return (enc = null);
  }
}
