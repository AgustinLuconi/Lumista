// Archivos PSD de Photoshop: leer y escribir. La librería (ag-psd) se carga recién al usarla.
import type * as AgPsd from 'ag-psd';
import type { Layer as PsdLayer, LayerMaskData, Psd } from 'ag-psd';
import { compileAdjustment } from '@/core/adjust/apply';
import { Bitmap } from '@/core/bitmap';
import { layerBounds, renderDoc, renderRegion } from '@/core/compose';
import { MAX_AREA, MAX_SIDE, newId } from '@/core/editor';
import { rect } from '@/core/rect';
import { loadFont, renderText } from '@/core/text';
import * as tree from '@/core/tree';
import type { AdjustLayer, Doc, Layer, LayerMask, RasterLayer, TextLayer } from '@/core/types';
import { clamp, createCanvas, ctx2d, uid } from '@/core/util';
import { UserFacingError } from '@/lib/ai/errors';
import { FONTS } from '@/panels/TextPanel';
import {
  adjustFromPsd,
  adjustToPsd,
  blendFromPsd,
  blendToPsd,
  colorToHex,
  isApproximate,
  lockedFromPsd,
  PsdNotes,
  textAnchor,
  textFromPsd,
  textToPsd,
} from './psd-map';

const breathe = () => new Promise<void>((r) => setTimeout(r));
type Lib = typeof AgPsd;

/** Memoria máxima para las capas ya abiertas; si no alcanza, se abre la imagen final. */
const MAX_BYTES = MAX_AREA >= 80e6 ? 2e9 : 7e8;

function checkHeader(buffer: ArrayBuffer): { depth: number; mode: number } {
  const bad = () => new UserFacingError('Este PSD está dañado o incompleto: no se puede abrir.');
  if (buffer.byteLength < 30) throw bad();
  const v = new DataView(buffer);
  if (v.getUint32(0) !== 0x38425053 || ![1, 2].includes(v.getUint16(4))) throw bad();
  const h = v.getUint32(14);
  const w = v.getUint32(18);
  const depth = v.getUint16(22);
  const mode = v.getUint16(24);
  if (!w || !h) throw bad();
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_AREA)
    throw new UserFacingError(
      `Este PSD mide ${w} × ${h} píxeles y es demasiado grande para este equipo. Achicalo antes de abrirlo.`,
    );
  const names: Record<number, string> = { 7: 'multicanal', 8: 'duotono', 9: 'Lab' };
  if (names[mode])
    throw new UserFacingError(
      `Este PSD está en modo ${names[mode]}, que no se puede abrir. En Photoshop: Imagen → Modo → Color RGB, y guardalo de nuevo.`,
    );
  return { depth, mode };
}

const sizeOf = (l: { left?: number; right?: number; top?: number; bottom?: number }): [number, number] => [
  Math.max(0, (l.right ?? 0) - (l.left ?? 0)),
  Math.max(0, (l.bottom ?? 0) - (l.top ?? 0)),
];

/** La máscara de Photoshop es gris (blanco = se ve); la nuestra usa la transparencia. */
function maskFromCanvas(c: HTMLCanvasElement | undefined, m: LayerMaskData): LayerMask {
  const outside = (m.defaultColor ?? 255) >= 128 ? 1 : 0;
  const base = { outside, enabled: !m.disabled } as const;
  if (!c) return { ...base, bmp: outside ? opaque(1, 1) : new Bitmap([1, 1]), x: 0, y: 0 };
  const g = ctx2d(c, true);
  const density = clamp(m.userMaskDensity ?? 1, 0, 1);
  // Por franjas, para no duplicar la memoria de una máscara enorme.
  for (let y = 0; y < c.height; y += 512) {
    const img = g.getImageData(0, y, c.width, Math.min(512, c.height - y));
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i + 3] = 255 - (255 - d[i]!) * density;
      d[i] = d[i + 1] = d[i + 2] = 255;
    }
    g.putImageData(img, 0, y);
  }
  return { ...base, bmp: new Bitmap(c), x: Math.round(m.left ?? 0), y: Math.round(m.top ?? 0) };
}

function opaque(w: number, h: number, color = '#fff'): Bitmap {
  const b = new Bitmap([w, h]);
  b.ctx.fillStyle = color;
  b.ctx.fillRect(0, 0, b.w, b.h);
  return b;
}

/** Máscara vectorial: se dibuja como máscara común. */
function maskFromPaths(v: NonNullable<PsdLayer['vectorMask']>, w: number, h: number): LayerMask {
  const c = createCanvas(w, h);
  const g = ctx2d(c, true);
  g.fillStyle = '#fff';
  const first = v.paths[0]?.operation;
  if (v.fillStartsWithAllPixels || first === 'subtract') g.fillRect(0, 0, w, h);
  for (const p of v.paths) {
    if (p.knots.length < 2) continue;
    g.globalCompositeOperation =
      p.operation === 'subtract'
        ? 'destination-out'
        : p.operation === 'intersect'
          ? 'destination-in'
          : p.operation === 'exclude'
            ? 'xor'
            : 'source-over';
    g.beginPath();
    const k = p.knots.map((n) => n.points);
    g.moveTo(k[0]![2]!, k[0]![3]!);
    for (let i = 1; i <= k.length; i++) {
      const a = k[i - 1]!;
      const b = k[i % k.length]!;
      g.bezierCurveTo(a[4]!, a[5]!, b[0]!, b[1]!, b[2]!, b[3]!);
    }
    g.fill(p.fillRule === 'even-odd' ? 'evenodd' : 'nonzero');
  }
  if (v.invert) {
    g.globalCompositeOperation = 'xor';
    g.fillRect(0, 0, w, h);
  }
  return { bmp: new Bitmap(c), x: 0, y: 0, outside: 0, enabled: !v.disable };
}

/** Primera fila con algo dibujado. */
function inkTop(b: Bitmap): number {
  const d = b.ctx.getImageData(0, 0, b.w, b.h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]! > 40) return Math.floor(i / 4 / b.w);
  return 0;
}

class Reader {
  constructor(
    private lib: Lib,
    private psd: Psd,
    private notes: PsdNotes,
    private progress?: (f: number) => void,
  ) {}
  private done = 0;
  private total = 1;

  private count(ls: readonly PsdLayer[]): number {
    return ls.reduce((n, l) => n + 1 + this.count(l.children ?? []), 0);
  }

  async layers(ls: readonly PsdLayer[]): Promise<Layer[]> {
    this.total = Math.max(1, this.count(ls));
    return this.list(ls);
  }

  private async list(ls: readonly PsdLayer[]): Promise<Layer[]> {
    const out: Layer[] = [];
    for (const l of ls) {
      const n = await this.layer(l);
      if (n) out.push(n);
      // Se suelta lo ya leído y se deja respirar a la pantalla.
      delete l.rawData;
      this.progress?.(++this.done / this.total);
      await breathe();
    }
    return out;
  }

  private mask(l: PsdLayer): LayerMask | null {
    if (l.mask) {
      if (l.mask.userMaskFeather) this.notes.feather++;
      return maskFromCanvas(this.lib.getLayerMaskCanvas(l), l.mask);
    }
    return l.vectorMask?.paths.length ? maskFromPaths(l.vectorMask, this.psd.width, this.psd.height) : null;
  }

  private async layer(l: PsdLayer): Promise<Layer | null> {
    const { blend, exact } = blendFromPsd(l.blendMode);
    if (!exact) this.notes.blends++;
    if (l.effects && !l.effects.disabled && !l.hidden) this.notes.effects++;
    const base = {
      id: newId(),
      name: l.name?.trim() || (l.children ? 'Grupo' : 'Capa'),
      visible: !l.hidden,
      opacity: clamp((l.opacity ?? 1) * (l.fillOpacity ?? 1), 0, 1),
      blend,
      locked: lockedFromPsd(l.protected),
      clip: !!l.clipping,
      mask: this.mask(l),
    };
    if (l.children) {
      const children = await this.list(l.children);
      // Un grupo "normal" (no transparente) se compone aparte: si adentro hay ajustes o fusiones se nota,
      // y una máscara que muestra todo logra lo mismo acá.
      const mixes = [...tree.walk(children)].some((c) => c.type === 'adjust' || c.blend !== 'source-over');
      if (l.blendMode === 'normal' && !base.mask && base.opacity === 1 && mixes)
        base.mask = { bmp: opaque(1, 1), x: 0, y: 0, outside: 1, enabled: true };
      return { ...base, type: 'group', children, open: l.opened !== false };
    }
    if (l.adjustment) {
      const adj = adjustFromPsd(l.adjustment);
      if (adj) return { ...base, type: 'adjust', adj };
      this.notes.adjust(l.adjustment);
      if (!l.rawData || !sizeOf(l)[0]) return null;
    }
    if (l.text) {
      const t = await this.text(l, base);
      if (t) return t;
      this.notes.texts++;
    }
    if (l.placedLayer) this.notes.smart++;
    const c = this.lib.getLayerCanvas(l);
    if (c)
      return {
        ...base,
        type: 'raster',
        bmp: new Bitmap(c),
        x: Math.round(l.left ?? 0),
        y: Math.round(l.top ?? 0),
      };
    if (l.vectorFill) {
      if (l.vectorFill.type === 'color') {
        const bmp = opaque(this.psd.width, this.psd.height, colorToHex(l.vectorFill.color));
        return { ...base, type: 'raster', bmp, x: 0, y: 0 };
      }
      this.notes.fills++;
      return null;
    }
    return { ...base, type: 'raster', bmp: new Bitmap([1, 1]), x: 0, y: 0 };
  }

  private async text(l: PsdLayer, base: Omit<TextLayer, 'type' | 'text' | 'cx' | 'cy' | 'angle'>) {
    const t = textFromPsd(l.text!, FONTS);
    if (!t) return null;
    // Las medidas dependen de la fuente: se la espera un momento.
    await Promise.race([loadFont(t.props), new Promise((r) => setTimeout(r, 2500))]);
    const b = renderText(t.props);
    const a = textAnchor(t.props, b.w);
    // En un cuadro, Photoshop corta los renglones solo: si no entra igual que acá, queda como imagen.
    if (t.box !== null && b.w - 2 * Math.ceil(t.props.size * 0.25) > t.box + 2) return null;
    let y = t.y;
    if (t.box !== null && Math.abs(t.angle) < 1e-3 && sizeOf(l)[1]) y = (l.top ?? 0) - inkTop(b) + a.y;
    if (!t.fontOk)
      this.notes.fonts.add((l.text!.styleRuns?.[0]?.style.font ?? l.text!.style?.font)?.name ?? '?');
    const dx = b.w / 2 - a.x;
    const dy = b.h / 2 - a.y;
    const cos = Math.cos(t.angle);
    const sin = Math.sin(t.angle);
    const layer: TextLayer = {
      ...base,
      type: 'text',
      text: t.props,
      angle: t.angle,
      cx: t.x + cos * dx - sin * dy,
      cy: y + sin * dx + cos * dy,
    };
    return layer;
  }
}

export interface PsdResult {
  doc: Doc;
  /** Lo que no se pudo abrir igual que en Photoshop. */
  warnings: string[];
}

export async function readPsd(
  buffer: ArrayBuffer,
  name = 'Imagen',
  progress?: (f: number) => void,
): Promise<PsdResult> {
  const { depth, mode } = checkHeader(buffer);
  const lib = await import('ag-psd');
  const notes = new PsdNotes();
  if (depth > 8) notes.deep = depth;
  notes.cmyk = mode === 4;
  try {
    const psd = lib.readPsd(buffer, {
      useRawData: true,
      skipThumbnail: true,
      skipLinkedFilesData: true,
      totalMemoryLimit: MAX_BYTES,
    });
    let bytes = 0;
    const add = (ls: readonly PsdLayer[]) => {
      for (const l of ls) {
        for (const r of [l, l.mask]) if (r) bytes += sizeOf(r)[0] * sizeOf(r)[1] * 4;
        add(l.children ?? []);
      }
    };
    add(psd.children ?? []);
    notes.flat = bytes > MAX_BYTES;
    let layers: Layer[] = [];
    if (psd.children?.length && !notes.flat) {
      delete psd.rawCompositeData;
      layers = await new Reader(lib, psd, notes, progress).layers(psd.children);
    }
    if (!layers.length) {
      // Un PSD sin capas (o con capas que no se pueden abrir): se usa la imagen final.
      const c = psd.rawCompositeData && lib.getCompositeCanvas(psd);
      if (!c) throw new UserFacingError('Este PSD no tiene nada que se pueda abrir.');
      layers = [raster('Fondo', new Bitmap(c), 0, 0)];
    }
    return {
      doc: { id: uid('d'), name, width: psd.width, height: psd.height, layers },
      warnings: notes.list(),
    };
  } catch (e) {
    if (e instanceof UserFacingError) throw e;
    console.error(e);
    throw new UserFacingError(
      e instanceof RangeError || /memory/i.test(String(e))
        ? 'No alcanza la memoria para abrir este PSD en este equipo.'
        : 'Este PSD está dañado o usa algo que todavía no se puede leer.',
    );
  }
}

const raster = (name: string, bmp: Bitmap, x: number, y: number): RasterLayer => ({
  id: newId(),
  name,
  visible: true,
  opacity: 1,
  blend: 'source-over',
  locked: false,
  clip: false,
  mask: null,
  type: 'raster',
  bmp,
  x,
  y,
});

// ---------- escribir ----------

function maskToPsd(m: LayerMask): LayerMaskData {
  const { w, h } = m.bmp;
  const c = createCanvas(w, h);
  const g = ctx2d(c, true);
  // Blanco donde se ve, negro donde no.
  g.drawImage(m.bmp.canvas, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  return {
    canvas: c,
    left: m.x,
    top: m.y,
    right: m.x + w,
    bottom: m.y + h,
    defaultColor: m.outside ? 255 : 0,
    disabled: !m.enabled,
  };
}

function toPsd(l: Layer, notes: Set<string>): PsdLayer[] {
  const base: PsdLayer = {
    name: l.name,
    hidden: !l.visible,
    opacity: l.opacity,
    blendMode: blendToPsd(l.blend),
    clipping: l.clip,
    ...(l.locked && { protected: { transparency: true, composite: true, position: true, all: true } }),
    ...(l.mask && { mask: maskToPsd(l.mask) }),
  };
  switch (l.type) {
    case 'raster':
      return [
        { ...base, canvas: l.bmp.canvas, left: l.x, top: l.y, right: l.x + l.bmp.w, bottom: l.y + l.bmp.h },
      ];
    case 'group': {
      // Igual que en el compositor: sin máscara, opacidad ni fusión, el grupo es transparente.
      const pass = !l.mask?.enabled && l.opacity === 1 && l.blend === 'source-over';
      return [
        {
          ...base,
          blendMode: pass ? 'pass through' : base.blendMode,
          opened: l.open,
          children: l.children.flatMap((c) => toPsd(c, notes)),
        },
      ];
    }
    case 'text': {
      const plain: TextLayer = {
        ...l,
        visible: true,
        opacity: 1,
        blend: 'source-over',
        clip: false,
        mask: null,
      };
      const b = layerBounds(plain)!;
      const r = rect(Math.floor(b.x), Math.floor(b.y), 0, 0);
      r.w = Math.max(1, Math.ceil(b.x + b.w) - r.x);
      r.h = Math.max(1, Math.ceil(b.y + b.h) - r.y);
      const bmp = renderText(l.text);
      const a = textAnchor(l.text, bmp.w);
      const dx = a.x - bmp.w / 2;
      const dy = a.y - bmp.h / 2;
      const cos = Math.cos(l.angle);
      const sin = Math.sin(l.angle);
      const x = l.cx + cos * dx - sin * dy;
      const y = l.cy + sin * dx + cos * dy;
      return [
        {
          ...base,
          canvas: renderRegion([plain], r),
          left: r.x,
          top: r.y,
          right: r.x + r.w,
          bottom: r.y + r.h,
          text: textToPsd(l.text, x, y, l.angle),
        },
      ];
    }
    case 'adjust':
      return adjustLayers(l, base, notes);
  }
}

function adjustLayers(l: AdjustLayer, base: PsdLayer, notes: Set<string>): PsdLayer[] {
  if (isApproximate(l.adj))
    notes.add(
      l.adj.kind === 'lut'
        ? 'Las tablas de color (LUT) van como "Consulta de colores": algunos programas no las leen.'
        : 'Los ajustes de luz y color van como curvas e intensidad: el resultado es parecido, no idéntico.',
    );
  const opacity = l.adj.kind === 'lut' ? (l.opacity * l.adj.amount) / 100 : l.opacity;
  return adjustToPsd(l.adj, compileAdjustment).map((adjustment, i) => ({
    ...base,
    name: i ? `${l.name} (${adjustment.type === 'vibrance' ? 'intensidad' : i + 1})` : l.name,
    opacity,
    adjustment,
    // Cada capa necesita su propia copia de la máscara al escribirse.
    ...(l.mask && i > 0 && { mask: maskToPsd(l.mask) }),
  }));
}

export async function writePsd(doc: Doc): Promise<{ blob: Blob; warnings: string[] }> {
  const lib = await import('ag-psd');
  const notes = new Set<string>();
  const canvas = renderDoc(doc);
  await breathe();
  const children = doc.layers.flatMap((l) => toPsd(l, notes));
  await breathe();
  try {
    const out = lib.writePsdUint8Array(
      { width: doc.width, height: doc.height, canvas, children },
      { generateThumbnail: true, noBackground: true },
    );
    return {
      blob: new Blob([out as Uint8Array<ArrayBuffer>], { type: 'image/vnd.adobe.photoshop' }),
      warnings: [...notes],
    };
  } catch (e) {
    console.error(e);
    throw new UserFacingError(
      'No se pudo armar el PSD: es demasiado grande para este equipo. Probá combinar capas o guardar el proyecto de Lumista.',
    );
  } finally {
    canvas.width = 0;
  }
}
