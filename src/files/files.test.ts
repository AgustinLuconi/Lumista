import { describe, expect, it } from 'vitest';
import { exportSize, formatBytes } from './export';
import { FORMAT_VERSION, parseDocument } from './project';
import { sniff } from './sniff';

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe('reconocer archivos', () => {
  it('por el contenido, aunque el nombre diga otra cosa', () => {
    expect(sniff(bytes('8BPS\0\x01'), 'foto.jpg')).toBe('psd');
    expect(sniff(bytes('\xff\xd8\xff\xe0'), 'sin nombre')).toBe('image');
    expect(sniff(bytes('\0\0\0\x20ftypavif\0\0\0\0'), 'x')).toBe('image');
    expect(sniff(bytes('\0\0\0\x20ftypheic\0\0\0\0'), 'IMG_1.jpg')).toBe('heic');
    expect(sniff(bytes('PK\x03\x04' + '\0'.repeat(26) + 'document.json'), '12345')).toBe('lumista');
    expect(sniff(bytes('<?xml version="1.0"?><svg xmlns="'), 'x')).toBe('svg');
  });
  it('lo que no es una imagen se rechaza', () => {
    expect(sniff(bytes('%PDF-1.7'), 'a.pdf', 'application/pdf')).toBe('other');
    expect(sniff(bytes('PK\x03\x04'), 'a.docx')).toBe('other');
  });
  it('un archivo roto conserva su tipo por la extensión', () => {
    expect(sniff(bytes('nada'), 'a.PSD')).toBe('psd');
    expect(sniff(bytes('nada'), 'a.lumista')).toBe('lumista');
    expect(sniff(bytes('nada'), 'a.png')).toBe('image');
  });
});

describe('tamaño de exportación', () => {
  it('escala y no agranda con los tamaños fijos', () => {
    expect(exportSize(6000, 4000, '50', 0)).toEqual([3000, 2000]);
    expect(exportSize(6000, 4000, '2048', 0)).toEqual([2048, 1365]);
    expect(exportSize(800, 600, '2048', 0)).toEqual([800, 600]);
    expect(exportSize(800, 600, 'custom', 1600)).toEqual([1600, 1200]);
    expect(exportSize(10, 5000, 'custom', 0.001)).toEqual([1, 500]);
  });
  it('pesos para leer', () => {
    expect(formatBytes(512)).toBe('512 bytes');
    expect(formatBytes(348_200)).toBe('348 KB');
    expect(formatBytes(2_340_000)).toBe('2,3 MB');
  });
});

describe('validar un proyecto', () => {
  const layer = {
    id: 'a',
    name: 'Capa',
    opacity: 1,
    blend: 'multiply',
    mask: null,
    type: 'raster',
    bmp: 'b.0',
    x: 0,
    y: 0,
  };
  const doc = { app: 'lumista', version: 1, id: 'd1', name: 'P', width: 10, height: 10, layers: [layer] };
  const parse = (o: unknown) => () => parseDocument(JSON.stringify(o));
  it('acepta uno bueno', () => expect(parse(doc)).not.toThrow());
  it('avisa si es de una versión más nueva', () =>
    expect(parse({ ...doc, version: FORMAT_VERSION + 1, layers: 'otra cosa' })).toThrow(/más nueva/));
  it('rechaza lo que está mal', () => {
    expect(() => parseDocument('{')).toThrow(/dañado/);
    for (const bad of [
      null,
      [],
      { ...doc, app: 'otra' },
      { ...doc, width: 0 },
      { ...doc, layers: [{ ...layer, blend: 'raro' }] },
      { ...doc, layers: [{ ...layer, x: 'uno' }] },
      { ...doc, layers: [{ ...layer, type: 'video' }] },
      { ...doc, layers: [layer, layer] },
      { ...doc, layers: [{ ...layer, type: 'adjust', adj: { kind: 'nuevo' } }] },
    ])
      expect(parse(bad)).toThrow(/dañado/);
  });
});
