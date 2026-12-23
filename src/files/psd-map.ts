// Equivalencias entre Lumista y Photoshop. Son funciones puras: se prueban sin canvas ni archivos.
import type {
  AdjustmentLayer,
  BlendMode as PsdBlend,
  Color,
  HueSaturationAdjustmentChannel,
  Layer as PsdLayer,
  LayerTextData,
  LevelsAdjustmentChannel,
  TextStyle,
} from 'ag-psd';
import type { Adjustment, BasicAdj, CurvePoint, HueRange, LevelsChannel, LutAdj } from '@/core/adjust/types';
import type { BlendMode, TextProps } from '@/core/types';
import { clamp } from '@/core/util';

// ---------- modos de fusión ----------

const BLENDS: Record<BlendMode, PsdBlend> = {
  'source-over': 'normal',
  darken: 'darken',
  multiply: 'multiply',
  'color-burn': 'color burn',
  lighten: 'lighten',
  screen: 'screen',
  'color-dodge': 'color dodge',
  lighter: 'linear dodge',
  overlay: 'overlay',
  'soft-light': 'soft light',
  'hard-light': 'hard light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};
const FROM_BLEND = new Map(Object.entries(BLENDS).map(([a, b]) => [b, a as BlendMode]));
/** Los que no existen en el navegador: el más parecido. */
const NEAREST: Partial<Record<PsdBlend, BlendMode>> = {
  dissolve: 'source-over',
  'linear burn': 'color-burn',
  'darker color': 'darken',
  'lighter color': 'lighten',
  'vivid light': 'hard-light',
  'linear light': 'hard-light',
  'pin light': 'hard-light',
  'hard mix': 'hard-light',
  subtract: 'difference',
  divide: 'color-dodge',
};

export const blendToPsd = (b: BlendMode): PsdBlend => BLENDS[b] ?? 'normal';
export function blendFromPsd(b: PsdBlend | undefined): { blend: BlendMode; exact: boolean } {
  if (!b || b === 'pass through') return { blend: 'source-over', exact: true };
  const same = FROM_BLEND.get(b);
  return same ? { blend: same, exact: true } : { blend: NEAREST[b] ?? 'source-over', exact: false };
}

// ---------- curvas ----------

const byte = (v: number) => clamp(Math.round(v), 0, 255);

/** Pocos puntos que siguen una tabla de 256 valores (Photoshop admite hasta 19). */
export function fitCurve(values: ArrayLike<number>, max = 14): CurvePoint[] {
  const xs = [0, 255];
  const at = (x: number) => values[x] ?? x;
  while (xs.length < max) {
    let worst = 1.2;
    let pick = -1;
    for (let i = 1; i < xs.length; i++) {
      const a = xs[i - 1]!;
      const b = xs[i]!;
      for (let x = a + 4; x <= b - 4; x++) {
        const e = Math.abs(at(x) - (at(a) + ((at(b) - at(a)) * (x - a)) / (b - a)));
        if (e > worst) {
          worst = e;
          pick = x;
        }
      }
    }
    if (pick < 0) break;
    xs.push(pick);
    xs.sort((a, b) => a - b);
  }
  return xs.map((x) => [x, byte(at(x))] as const);
}

const LINE: readonly CurvePoint[] = [
  [0, 0],
  [255, 255],
];
const toNodes = (p: readonly CurvePoint[]) =>
  (p.length < 2 ? LINE : p)
    .slice(0, 19)
    .map(([input, output]) => ({ input: byte(input), output: byte(output) }));
const isLine = (p: readonly CurvePoint[]) => p.every(([x, y]) => Math.abs(x - y) <= 1);

function fromNodes(nodes: readonly { input: number; output: number }[] | undefined): readonly CurvePoint[] {
  if (!nodes || nodes.length < 2) return LINE;
  const seen = new Set<number>();
  return nodes
    .map((n) => [byte(n.input), byte(n.output)] as const)
    .sort((a, b) => a[0] - b[0])
    .filter(([x]) => !seen.has(x) && !!seen.add(x));
}

// ---------- ajustes ----------

const RANGES: Record<Exclude<HueRange, 'all'>, readonly [number, number, number, number]> = {
  reds: [315, 345, 15, 45],
  yellows: [15, 45, 75, 105],
  greens: [75, 105, 135, 165],
  cyans: [135, 165, 195, 225],
  blues: [195, 225, 255, 285],
  magentas: [255, 285, 315, 345],
};

const levelsToPsd = (c: LevelsChannel): LevelsAdjustmentChannel => ({
  shadowInput: clamp(Math.round(c.black), 0, 253),
  highlightInput: clamp(Math.round(c.white), 2, 255),
  shadowOutput: byte(c.outBlack),
  highlightOutput: byte(c.outWhite),
  midtoneInput: clamp(c.gamma, 0.1, 9.99),
});
const levelsFromPsd = (c: LevelsAdjustmentChannel | undefined): LevelsChannel =>
  c
    ? {
        black: byte(c.shadowInput),
        gamma: clamp(c.midtoneInput || 1, 0.1, 9.99),
        white: byte(c.highlightInput),
        outBlack: byte(c.shadowOutput),
        outWhite: byte(c.highlightOutput),
      }
    : { black: 0, gamma: 1, white: 255, outBlack: 0, outWhite: 255 };

/**
 * "Luz y color" no existe en Photoshop: la parte de luz y temperatura se mide sobre una escala de grises y se
 * escribe como curvas; la de intensidad, como un ajuste de intensidad.
 */
export function basicToPsd(
  adj: BasicAdj,
  compile: (a: Adjustment) => (d: Uint8ClampedArray) => void,
): AdjustmentLayer[] {
  const ramp = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) ramp.set([i, i, i, 255], i * 4);
  compile({ ...adj, vibrance: 0, saturation: 0 })(ramp);
  const channel = (k: number) => fitCurve(Array.from({ length: 256 }, (_, i) => ramp[i * 4 + k]!));
  const rgb = [channel(0), channel(1), channel(2)];
  const out: AdjustmentLayer[] = [];
  const color = adj.vibrance !== 0 || adj.saturation !== 0;
  if (!rgb.every(isLine) || !color)
    out.push({ type: 'curves', channels: [toNodes(LINE), ...rgb.map(toNodes)] });
  if (color)
    out.push({
      type: 'vibrance',
      vibrance: Math.round(adj.vibrance),
      saturation: Math.round(adj.saturation),
    });
  return out;
}

/** Texto .cube de una tabla de color. */
export function lutToCube(l: LutAdj): string {
  const rows = [`TITLE "${l.name.replace(/["\r\n]/g, '')}"`, `LUT_3D_SIZE ${l.size}`];
  for (let i = 0; i + 2 < l.data.length; i += 3)
    rows.push(`${l.data[i]!.toFixed(6)} ${l.data[i + 1]!.toFixed(6)} ${l.data[i + 2]!.toFixed(6)}`);
  return rows.join('\n') + '\n';
}
export function cubeToLut(text: string, name: string): LutAdj | null {
  const row = (k: string) =>
    new RegExp(`^\\s*${k}\\s+(.+)$`, 'm').exec(text)?.[1]?.trim().split(/\s+/).map(Number);
  const size = row('LUT_3D_SIZE')?.[0] ?? 0;
  const domain = [...(row('DOMAIN_MIN') ?? [0]), ...(row('DOMAIN_MAX') ?? [1]).map((v) => v - 1)];
  if (!(size >= 2 && size <= 65) || domain.some((v) => v !== 0)) return null;
  const nums = text
    .split(/\r?\n/)
    .filter((r) => /^\s*[-\d.]/.test(r))
    .flatMap((r) => r.trim().split(/\s+/).slice(0, 3).map(Number));
  if (nums.length !== size ** 3 * 3 || nums.some((n) => !Number.isFinite(n))) return null;
  return { kind: 'lut', name, size, data: Float32Array.from(nums, (n) => clamp(n, 0, 1)), amount: 100 };
}

export function adjustToPsd(
  adj: Adjustment,
  compile: (a: Adjustment) => (d: Uint8ClampedArray) => void,
): AdjustmentLayer[] {
  switch (adj.kind) {
    case 'invert':
      return [{ type: 'invert' }];
    case 'curves':
      return [{ type: 'curves', channels: [adj.rgb, adj.r, adj.g, adj.b].map(toNodes) }];
    case 'levels':
      return [{ type: 'levels', channels: [adj.rgb, adj.r, adj.g, adj.b].map(levelsToPsd) }];
    case 'hsl': {
      const ch = (k: Exclude<HueRange, 'all'>): HueSaturationAdjustmentChannel => {
        const [a, b, c, d] = RANGES[k];
        const { h, s, l } = adj.ranges[k];
        return { a, b, c, d, hue: h, saturation: s, lightness: l };
      };
      const { h, s, l } = adj.ranges.all;
      return [
        {
          type: 'hue/saturation',
          master: { hue: h, saturation: s, lightness: l },
          reds: ch('reds'),
          yellows: ch('yellows'),
          greens: ch('greens'),
          cyans: ch('cyans'),
          blues: ch('blues'),
          magentas: ch('magentas'),
        },
      ];
    }
    case 'bw': {
      const { kind: _, ...w } = adj;
      return [{ type: 'black & white', ...w, useTint: false }];
    }
    case 'basic':
      return basicToPsd(adj, compile);
    case 'lut':
      return [
        {
          type: 'color lookup',
          lookupType: '3dlut',
          name: adj.name,
          dither: false,
          lutFormat: 'cube',
          dataOrder: 'rgb',
          tableOrder: 'bgr',
          lut3DFileData: new TextEncoder().encode(lutToCube(adj)),
          lut3DFileName: `${adj.name}.cube`,
        },
      ];
  }
}

const BASIC: BasicAdj = {
  kind: 'basic',
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  tint: 0,
  vibrance: 0,
  saturation: 0,
};

/** null = no hay equivalente. */
export function adjustFromPsd(a: AdjustmentLayer): Adjustment | null {
  switch (a.type) {
    case 'invert':
      return { kind: 'invert' };
    case 'curves': {
      const at = (i: number) => {
        const map = a.values?.[i];
        return map?.length ? fitCurve(map) : fromNodes(a.channels?.[i]);
      };
      return { kind: 'curves', rgb: at(0), r: at(1), g: at(2), b: at(3) };
    }
    case 'levels': {
      const at = (i: number) => levelsFromPsd(a.channels?.[i]);
      return { kind: 'levels', rgb: at(0), r: at(1), g: at(2), b: at(3) };
    }
    case 'hue/saturation': {
      if (a.colorize) return null;
      const at = (c: { hue: number; saturation: number; lightness: number } | undefined) => ({
        h: clamp(c?.hue ?? 0, -180, 180),
        s: clamp(c?.saturation ?? 0, -100, 100),
        l: clamp(c?.lightness ?? 0, -100, 100),
      });
      return {
        kind: 'hsl',
        ranges: {
          all: at(a.master),
          reds: at(a.reds),
          yellows: at(a.yellows),
          greens: at(a.greens),
          cyans: at(a.cyans),
          blues: at(a.blues),
          magentas: at(a.magentas),
        },
      };
    }
    case 'black & white':
      return {
        kind: 'bw',
        reds: a.reds ?? 40,
        yellows: a.yellows ?? 60,
        greens: a.greens ?? 40,
        cyans: a.cyans ?? 60,
        blues: a.blues ?? 20,
        magentas: a.magentas ?? 80,
      };
    case 'brightness/contrast':
      return {
        ...BASIC,
        // Brillo va de -150 a 150 en Photoshop (de -100 a 100 en el modo anterior).
        brightness: clamp(Math.round((a.brightness ?? 0) / (a.useLegacy ? 1 : 1.5)), -100, 100),
        contrast: clamp(Math.round(a.contrast ?? 0), -100, 100),
      };
    case 'vibrance':
      return {
        ...BASIC,
        vibrance: clamp(Math.round(a.vibrance ?? 0), -100, 100),
        saturation: clamp(Math.round(a.saturation ?? 0), -100, 100),
      };
    case 'exposure': {
      // La exposición de Photoshop es una fórmula conocida: con curvas queda igual.
      const { exposure = 0, offset = 0, gamma = 1 } = a;
      const p = fitCurve(
        Array.from({ length: 256 }, (_, i) => {
          const v = (i / 255) ** 2.2 * 2 ** exposure + offset;
          return 255 * clamp(Math.max(0, v) ** (1 / Math.max(0.01, gamma) / 2.2), 0, 1);
        }),
      );
      return { kind: 'curves', rgb: p, r: LINE, g: LINE, b: LINE };
    }
    case 'color lookup':
      return a.lut3DFileData && a.lutFormat === 'cube'
        ? cubeToLut(new TextDecoder().decode(a.lut3DFileData), a.name || 'LUT')
        : null;
    default:
      return null;
  }
}

/** Ajustes de "basic" que Photoshop no tiene tal cual (para avisar). */
export const isApproximate = (a: Adjustment): boolean => a.kind === 'basic' || a.kind === 'lut';

// ---------- colores y fuentes ----------

const hex2 = (v: number) => byte(v).toString(16).padStart(2, '0');
export function colorToHex(c: Color | undefined): string {
  if (!c) return '#000000';
  if ('fr' in c) return `#${hex2(c.fr * 255)}${hex2(c.fg * 255)}${hex2(c.fb * 255)}`;
  if ('r' in c) return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
  if ('c' in c) {
    const f = (v: number) => 255 * (1 - v / 255) * (1 - c.k / 255);
    return `#${hex2(f(c.c))}${hex2(f(c.m))}${hex2(f(c.y))}`;
  }
  if ('k' in c) return `#${hex2(c.k).repeat(3)}`;
  return '#000000';
}
export const hexToColor = (h: string): { r: number; g: number; b: number } => {
  const n = parseInt(h.slice(1, 7), 16) || 0;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};

const WEIGHTS: readonly (readonly [RegExp, number])[] = [
  [/extra-?light|ultra-?light/i, 200],
  [/thin|hairline/i, 100],
  [/semi-?bold|demi/i, 600],
  [/extra-?bold|ultra-?bold|heavy/i, 800],
  [/black/i, 900],
  [/bold/i, 700],
  [/medium/i, 500],
  [/light/i, 300],
];
const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin',
  200: 'ExtraLight',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "Montserrat-BoldItalic" → familia de la app, peso y cursiva. `exact`: false si la fuente no está. */
export function fontFromPsd(
  name: string,
  fonts: readonly string[],
): { font: string; weight: number; italic: boolean; exact: boolean } {
  const cut = name.indexOf('-');
  const family = plain(cut > 0 ? name.slice(0, cut) : name).replace(/(mt|ps|psmt)$/, '');
  const style = cut > 0 ? name.slice(cut + 1) : name;
  const weight = WEIGHTS.find(([r]) => r.test(style))?.[1] ?? 400;
  const italic = /italic|oblique/i.test(style);
  const known = fonts.find((f) => plain(f) === family);
  if (known) return { font: known, weight, italic, exact: true };
  const guess = /slab|rockwell|courier|clarendon/.test(family)
    ? 'Roboto Slab'
    : /(?<!sans)serif|times|georgia|garamond|didot|bodoni|minion|playfair|baskerville/.test(family)
      ? 'Playfair Display'
      : /script|brush|cursive/.test(family)
        ? 'Pacifico'
        : /impact|condensed|league|bebas/.test(family)
          ? 'Oswald'
          : 'Inter';
  return { font: fonts.includes(guess) ? guess : (fonts[0] ?? guess), weight, italic, exact: false };
}

export function fontToPsd(t: Pick<TextProps, 'font' | 'weight' | 'italic'>): string {
  const w = WEIGHT_NAMES[clamp(Math.round(t.weight / 100) * 100, 100, 900)] ?? 'Regular';
  const style = t.italic ? (w === 'Regular' ? 'Italic' : `${w}Italic`) : w;
  return `${t.font.replace(/\s+/g, '')}-${style}`;
}

// ---------- texto ----------

/** Punto del bitmap de un texto donde Photoshop ancla la primera línea (sobre la línea de base). */
export function textAnchor(t: TextProps, w: number): { x: number; y: number } {
  const pad = Math.ceil(t.size * 0.25);
  return {
    x: t.align === 'left' ? pad : t.align === 'right' ? w - pad : w / 2,
    y: pad + (t.size * t.lineHeight) / 2 + t.size * 0.35,
  };
}

/** Salto de renglón con Mayúsculas + Intro en Photoshop. */
const SOFT_BREAK = String.fromCharCode(3);

export interface PsdText {
  props: TextProps;
  angle: number;
  /** Ancla de la primera línea en el documento (en un cuadro, la línea de base es aproximada). */
  x: number;
  y: number;
  /** Ancho del cuadro, si el texto está en uno. */
  box: number | null;
  fontOk: boolean;
}

const STYLE_KEYS = [
  'font',
  'fontSize',
  'fillColor',
  'fauxBold',
  'fauxItalic',
  'tracking',
  'leading',
  'autoLeading',
  'horizontalScale',
  'verticalScale',
  'baselineShift',
  'fontCaps',
  'underline',
  'strikethrough',
  'strokeFlag',
] as const satisfies readonly (keyof TextStyle)[];

/** Texto editable a partir del de Photoshop; null si tiene algo que acá no se puede representar. */
export function textFromPsd(t: LayerTextData, fonts: readonly string[]): PsdText | null {
  if (!t.text.trim() || t.orientation === 'vertical') return null;
  if ((t.warp?.style && t.warp.style !== 'none') || t.textOnPath || t.textPath) return null;
  // Un solo estilo en todo el texto (los espacios no cuentan).
  let style: TextStyle = { ...t.style };
  let seen: string | null = null;
  let at = 0;
  for (const run of t.styleRuns ?? []) {
    const part = t.text.slice(at, at + run.length);
    at += run.length;
    if (!part.trim()) continue;
    const s = { ...t.style, ...run.style };
    const key = JSON.stringify(STYLE_KEYS.map((k) => (k === 'font' ? s.font?.name : s[k]) ?? null));
    if (seen !== null && key !== seen) return null;
    seen = key;
    style = s;
  }
  const near = (v: number | undefined, d: number) => v === undefined || Math.abs(v - d) < 0.02;
  if (!near(style.horizontalScale, 1) || !near(style.verticalScale, 1) || !near(style.baselineShift, 0))
    return null;
  if (style.underline || style.strikethrough || style.strokeFlag || style.fontCaps === 1) return null;
  const just = new Set(
    (t.paragraphStyleRuns?.length ? t.paragraphStyleRuns.map((r) => r.style) : [{}]).map(
      (s) => ({ ...t.paragraphStyle, ...s }).justification ?? 'left',
    ),
  );
  if (just.size !== 1) return null;
  const [j] = [...just];
  const align = j === 'center' || j === 'right' ? j : 'left';
  // Solo giro y escala pareja.
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = t.transform ?? [];
  const sx = Math.hypot(a, b);
  const sy = Math.hypot(c, d);
  if (
    !(sx > 0) ||
    a * d - b * c <= 0 ||
    Math.abs(sx - sy) > sx * 0.02 ||
    Math.abs(a * c + b * d) > sx * sy * 0.02
  )
    return null;
  const fontSize = style.fontSize ?? 12;
  const size = Math.round(fontSize * sx * 100) / 100;
  if (!(size >= 1 && size <= 4000)) return null;
  const font = fontFromPsd(style.font?.name ?? '', fonts);
  const auto = style.autoLeading ?? style.leading === undefined;
  const lineHeight = auto ? (t.paragraphStyle?.autoLeading ?? 1.2) : (style.leading ?? 0) / fontSize;
  const clean = t.text.split(SOFT_BREAK).join('\n').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const box = t.shapeType === 'box' && t.boxBounds?.length === 4 ? t.boxBounds : null;
  const [l = 0, top = 0, r = 0] = box ?? [];
  const lx = box ? (align === 'left' ? l : align === 'right' ? r : (l + r) / 2) : 0;
  const ly = box ? top + fontSize * 0.9 : 0;
  return {
    props: {
      text: style.fontCaps === 2 ? clean.toUpperCase() : clean,
      font: font.font,
      size,
      weight: style.fauxBold ? Math.max(700, font.weight) : font.weight,
      italic: font.italic || !!style.fauxItalic,
      color: colorToHex(style.fillColor),
      align,
      lineHeight: Math.round(clamp(lineHeight || 1.2, 0.5, 5) * 1000) / 1000,
      spacing: Math.round(style.tracking ?? 0),
    },
    angle: Math.atan2(b, a),
    x: a * lx + c * ly + e,
    y: b * lx + d * ly + f,
    box: box ? (r - l) * sx : null,
    fontOk: font.exact,
  };
}

export function textToPsd(t: TextProps, x: number, y: number, angle: number): LayerTextData {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    text: t.text,
    transform: [cos, sin, -sin, cos, x, y],
    orientation: 'horizontal',
    antiAlias: 'smooth',
    shapeType: 'point',
    style: {
      font: { name: fontToPsd(t) },
      fontSize: t.size,
      autoLeading: false,
      leading: t.size * t.lineHeight,
      tracking: Math.round(t.spacing),
      fillColor: hexToColor(t.color),
    },
    paragraphStyle: { justification: t.align },
  };
}

// ---------- avisos ----------

const ADJUST_NAMES: Partial<Record<AdjustmentLayer['type'], string>> = {
  'color balance': 'balance de color',
  'photo filter': 'filtro de fotografía',
  'channel mixer': 'mezclador de canales',
  posterize: 'posterizar',
  threshold: 'umbral',
  'gradient map': 'mapa de degradado',
  'selective color': 'corrección selectiva',
  'hue/saturation': 'colorear',
  'color lookup': 'consulta de colores',
};

/** Junta lo que no se pudo leer igual, para contarlo una sola vez. */
export class PsdNotes {
  effects = 0;
  smart = 0;
  blends = 0;
  texts = 0;
  fonts = new Set<string>();
  fills = 0;
  feather = 0;
  adjusts: string[] = [];
  deep = 0;
  cmyk = false;
  /** Solo se pudo usar la imagen final, sin capas. */
  flat = false;

  adjust(a: AdjustmentLayer): void {
    this.adjusts.push(ADJUST_NAMES[a.type] ?? a.type);
  }

  list(): string[] {
    const n = (c: number, one: string, many: string) => (c === 1 ? one : many.replace('#', String(c)));
    const out: string[] = [];
    if (this.flat)
      out.push(
        'Es demasiado grande para abrirlo con todas sus capas en este equipo: se abrió como una sola imagen.',
      );
    if (this.effects)
      out.push(
        n(
          this.effects,
          'Una capa tiene efectos (sombra, trazo, brillo…) que todavía no se pueden mostrar.',
          '# capas tienen efectos (sombra, trazo, brillo…) que todavía no se pueden mostrar.',
        ),
      );
    if (this.adjusts.length)
      out.push(
        `${n(this.adjusts.length, 'Un ajuste se omitió', '# ajustes se omitieron')} porque acá no existe: ${[...new Set(this.adjusts)].join(', ')}.`,
      );
    if (this.fills)
      out.push(
        n(
          this.fills,
          'Un relleno de degradado o patrón se omitió.',
          '# rellenos de degradado o patrón se omitieron.',
        ),
      );
    if (this.smart)
      out.push(
        n(
          this.smart,
          'Un objeto inteligente se abrió como imagen.',
          '# objetos inteligentes se abrieron como imagen.',
        ),
      );
    if (this.texts)
      out.push(
        n(
          this.texts,
          'Un texto se abrió como imagen, porque mezcla estilos o está deformado.',
          '# textos se abrieron como imagen, porque mezclan estilos o están deformados.',
        ),
      );
    if (this.fonts.size) {
      const f = [...this.fonts];
      out.push(
        `${f.length === 1 ? 'Falta la fuente' : 'Faltan las fuentes'} ${f.slice(0, 4).join(', ')}${f.length > 4 ? ` y ${f.length - 4} más` : ''}: se ${f.length === 1 ? 'usó una parecida' : 'usaron otras parecidas'}.`,
      );
    }
    if (this.blends)
      out.push(
        n(
          this.blends,
          'Un modo de fusión se cambió por el más parecido.',
          '# modos de fusión se cambiaron por los más parecidos.',
        ),
      );
    if (this.feather) out.push('El desvanecido de las máscaras no se aplicó.');
    if (this.cmyk)
      out.push('Estaba en CMYK (para imprenta): los colores se pasaron a RGB y pueden cambiar un poco.');
    if (this.deep) out.push(`Tenía ${this.deep} bits por color: se pasó a 8, como una foto común.`);
    return out;
  }
}

/** true si la capa está bloqueada para editar. */
export const lockedFromPsd = (p: PsdLayer['protected']): boolean =>
  !!(p?.all || (p?.composite && p.position));
