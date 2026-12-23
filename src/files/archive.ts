// Archivo .lumista: un zip con document.json (la descripción de las capas), images/*.png y manifest.json
// (la suma de control de cada parte, para detectar archivos dañados). Los PNG van sin volver a comprimir.
import type { Doc } from '@/core/types';
import { UserFacingError } from '@/lib/ai/errors';
import { bitmapsOf, encodePng, FORMAT_VERSION, fromJson, parseDocument, toJson } from './project';

export const ARCHIVE_TYPE = 'application/x-lumista';
const BROKEN = 'Este archivo de Lumista está dañado o incompleto: no se puede abrir.';
/** Tope de lo que ocupa abierto, para que un archivo malicioso no agote la memoria. */
const MAX_OPEN = 3e9;

type Bytes = Uint8Array<ArrayBuffer>;
const bytesOf = async (b: Blob): Promise<Bytes> => new Uint8Array(await b.arrayBuffer());

export async function writeArchive(doc: Doc, progress?: (f: number) => void): Promise<Blob> {
  const { Zip, ZipDeflate, ZipPassThrough } = await import('fflate');
  // Se toma todo de una vez: si se sigue pintando, no se mezcla.
  const json = toJson(doc);
  const all = [...bitmapsOf(doc)];
  const parts: BlobPart[] = [];
  let fail: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) fail = err;
    else parts.push(chunk as Bytes);
  });
  const crc: Record<string, number> = {};
  const add = (name: string, data: Uint8Array, pack: boolean) => {
    const f = pack ? new ZipDeflate(name) : new ZipPassThrough(name);
    zip.add(f);
    f.push(data, true);
    crc[name] = f.crc >>> 0;
  };
  const text = new TextEncoder();
  add('document.json', text.encode(json), true);
  for (const [i, [k, b]] of all.entries()) {
    add(`images/${k}.png`, await bytesOf(await encodePng(b)), false);
    progress?.((i + 1) / all.length);
  }
  add('manifest.json', text.encode(JSON.stringify({ app: 'lumista', version: FORMAT_VERSION, crc })), false);
  zip.end();
  if (fail) throw fail;
  return new Blob(parts, { type: ARCHIVE_TYPE });
}

/** Lee y revisa todo antes de devolver el documento: nunca queda uno abierto a medias. */
export async function readArchive(buffer: ArrayBuffer): Promise<Doc> {
  const { unzip, ZipPassThrough } = await import('fflate');
  let total = 0;
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(
      new Uint8Array(buffer),
      {
        filter: (f) => {
          total += f.originalSize;
          return total < MAX_OPEN && /^(document\.json|manifest\.json|images\/[\w.-]+\.png)$/.test(f.name);
        },
      },
      (err, data) => (err ? reject(err) : resolve(data)),
    ),
  ).catch((e: unknown) => {
    console.error(e);
    throw new UserFacingError(BROKEN);
  });
  if (total >= MAX_OPEN) throw new UserFacingError('Este proyecto es demasiado grande para este equipo.');
  const doc = files['document.json'];
  if (!doc) throw new UserFacingError(BROKEN);
  const json = new TextDecoder().decode(doc);
  // Primero la versión: uno más nuevo puede tener otra forma, y el mensaje tiene que ser ese.
  parseDocument(json);
  const manifest = files['manifest.json'];
  if (manifest) {
    let crc: Record<string, number>;
    try {
      crc = (JSON.parse(new TextDecoder().decode(manifest)) as { crc: Record<string, number> }).crc;
    } catch {
      throw new UserFacingError(BROKEN);
    }
    for (const [name, sum] of Object.entries(crc ?? {})) {
      const data = files[name];
      const f = new ZipPassThrough(name);
      f.ondata = () => {};
      if (data) f.push(data, true);
      if (!data || f.crc >>> 0 !== sum) throw new UserFacingError(BROKEN);
    }
  }
  const images = new Map<string, Blob>();
  for (const [name, data] of Object.entries(files))
    if (name.startsWith('images/'))
      images.set(name.slice(7, -4), new Blob([data as Bytes], { type: 'image/png' }));
  return fromJson(json, images, () => {
    throw new UserFacingError(BROKEN);
  });
}
