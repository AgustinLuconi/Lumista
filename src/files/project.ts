// Convierte un documento en JSON + imágenes PNG y al revés. Lo usan el autoguardado y el archivo .lumista.
import { Bitmap } from '@/core/bitmap';
import type { Adjustment } from '@/core/adjust/types';
import type { Doc, Layer } from '@/core/types';
import * as tree from '@/core/tree';
import { canvasToBlob, createCanvas, ctx2d } from '@/core/util';
import { UserFacingError } from '@/lib/ai/errors';

export const FORMAT_VERSION = 1;

type Json = Record<string, unknown>;

/** Clave de una imagen: cambia cuando cambian sus píxeles, así se sabe si ya está guardada. */
export const bitmapKey = (b: Bitmap): string => {
  const k = known.get(b);
  return k?.rev === b.rev ? k.key : `${b.id}.${b.rev}`;
};
/** Clave con la que se leyó cada imagen: mientras no cambie, no hace falta volver a guardarla. */
const known = new WeakMap<Bitmap, { rev: number; key: string }>();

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

const NEWER =
  'Este proyecto se hizo con una versión más nueva de Lumista. Actualizá la página y probá de nuevo.';
const BROKEN = 'Este proyecto está dañado y no se puede abrir.';
const BLENDS = new Set<unknown>(
  (
    'source-over darken multiply color-burn lighten screen color-dodge lighter overlay soft-light hard-light ' +
    'difference exclusion hue saturation color luminosity'
  ).split(' '),
);
const KINDS = new Set<unknown>(['curves', 'levels', 'hsl', 'basic', 'lut', 'bw', 'invert']);

function check(ok: unknown): asserts ok {
  if (!ok) throw new UserFacingError(BROKEN);
}

/** Revisa que el JSON tenga la forma esperada antes de armar nada. Tira un error para mostrar si no. */
export function parseDocument(json: string): Json & { layers: Json[] } {
  const obj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
  const num = (...v: unknown[]) => v.every((n) => typeof n === 'number' && Number.isFinite(n));
  const side = (v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 30000;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    check(false);
  }
  check(obj(raw) && raw.app === 'lumista');
  if (num(raw.version) && (raw.version as number) > FORMAT_VERSION) throw new UserFacingError(NEWER);
  check(typeof raw.id === 'string' && typeof raw.name === 'string' && side(raw.width) && side(raw.height));
  const ids = new Set<string>();
  const layers = (ls: unknown, depth: number): void => {
    check(Array.isArray(ls) && depth < 60);
    for (const l of ls as unknown[]) {
      check(obj(l) && typeof l.id === 'string' && !ids.has(l.id) && typeof l.name === 'string');
      ids.add(l.id as string);
      check(num(l.opacity) && BLENDS.has(l.blend));
      if (l.mask != null)
        check(obj(l.mask) && typeof l.mask.bmp === 'string' && num(l.mask.x, l.mask.y, l.mask.outside));
      if (l.type === 'raster') check(typeof l.bmp === 'string' && num(l.x, l.y));
      else if (l.type === 'group') layers(l.children, depth + 1);
      else if (l.type === 'text')
        check(num(l.cx, l.cy, l.angle) && obj(l.text) && typeof l.text.text === 'string' && num(l.text.size));
      else check(l.type === 'adjust' && obj(l.adj) && KINDS.has(l.adj.kind));
    }
  };
  layers(raw.layers, 0);
  return raw as Json & { layers: Json[] };
}

/**
 * Rearma el documento. Si falta una imagen, esa capa queda vacía en vez de perder todo, y se avisa con `onMissing`
 * (que puede tirar un error para no abrir).
 */
export async function fromJson(
  json: string,
  images: ReadonlyMap<string, Blob>,
  onMissing?: (count: number) => void,
): Promise<Doc> {
  const raw = parseDocument(json);
  const loaded = new Map<string, Bitmap>();
  await Promise.all(
    [...images].map(async ([k, b]) => {
      try {
        const bmp = await blobToBitmap(b);
        known.set(bmp, { rev: bmp.rev, key: k });
        loaded.set(k, bmp);
      } catch (e) {
        console.error('Imagen dañada en el proyecto', k, e);
      }
    }),
  );
  let missing = 0;
  const get = (k: unknown) => {
    const b = loaded.get(k as string);
    if (!b) missing++;
    return b ?? new Bitmap([1, 1]);
  };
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
  const layers = raw.layers.map(layer);
  if (missing) onMissing?.(missing);
  return {
    id: raw.id as string,
    name: raw.name as string,
    width: raw.width as number,
    height: raw.height as number,
    layers,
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
