// Reconoce un archivo por sus primeros bytes: en el celular muchas veces llega sin extensión ni tipo.
export type FileKind = 'psd' | 'lumista' | 'image' | 'svg' | 'heic' | 'other';

const IMAGE_EXT = /\.(jpe?g|jfif|png|webp|avif|gif|bmp|ico)$/i;

export function sniff(head: Uint8Array, name: string, type = ''): FileKind {
  const text = String.fromCharCode(...head.subarray(0, 256));
  const at = (i: number, s: string) => text.startsWith(s, i);
  if (at(0, '8BPS')) return 'psd';
  if (at(0, '\x89PNG') || at(0, '\xff\xd8\xff') || at(0, 'GIF8') || at(0, 'BM')) return 'image';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image';
  if (at(4, 'ftyp')) {
    const brands = text.slice(8, 40);
    if (/avif|avis/.test(brands)) return 'image';
    if (/hei[cxsm]|hev[cxms]|mif1|msf1/.test(brands)) return 'heic';
    return 'other';
  }
  // Un proyecto es un zip cuya primera parte es document.json.
  if (at(0, 'PK')) return at(30, 'document.json') || /\.lumista$/i.test(name) ? 'lumista' : 'other';
  if (/<svg[\s>]/i.test(text) || ((/\.svg$/i.test(name) || type === 'image/svg+xml') && /^\W*</.test(text)))
    return 'svg';
  // Con la extensión pero otro contenido, está dañado: que lo diga quien lo lee.
  if (/\.ps[db]$/i.test(name)) return 'psd';
  if (/\.lumista$/i.test(name)) return 'lumista';
  if (/\.hei[cf]$/i.test(name)) return 'heic';
  return IMAGE_EXT.test(name) || type.startsWith('image/') ? 'image' : 'other';
}
