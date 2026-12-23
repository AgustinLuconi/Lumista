// Cálculos puros sobre máscaras (arreglos de bytes, sin canvas): sirven en el hilo principal y en workers.
// Una máscara "gris" es un Uint8Array de w·h valores (255 = sujeto, 0 = fondo).

/** Lado de la entrada de U²-Net pequeño (1×3×320×320). */
export const MODEL_SIZE = 320;
const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;

/** Píxeles RGBA → tensor NCHW float32 normalizado como rembg (÷ máximo, luego media/desvío de ImageNet). */
export function toTensorData(rgba: ArrayLike<number>, n = rgba.length / 4): Float32Array {
  let max = 0;
  for (let i = 0; i < n * 4; i += 4) {
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    if (r > max) max = r;
    if (g > max) max = g;
    if (b > max) max = b;
  }
  max = max || 1;
  const data = new Float32Array(3 * n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    data[p] = (rgba[i]! / max - MEAN[0]) / STD[0];
    data[n + p] = (rgba[i + 1]! / max - MEAN[1]) / STD[1];
    data[2 * n + p] = (rgba[i + 2]! / max - MEAN[2]) / STD[2];
  }
  return data;
}

/** Salida del modelo → máscara gris con normalización mín-máx (como rembg). */
export function normalizePrediction(pred: ArrayLike<number>): Uint8Array<ArrayBuffer> {
  let mi = Infinity;
  let ma = -Infinity;
  for (let i = 0; i < pred.length; i++) {
    const v = pred[i]!;
    if (v < mi) mi = v;
    if (v > ma) ma = v;
  }
  const range = ma - mi || 1;
  const out = new Uint8Array(pred.length);
  for (let i = 0; i < pred.length; i++) out[i] = Math.round(((pred[i]! - mi) / range) * 255);
  return out;
}

/** Cambia el tamaño de una máscara gris con interpolación bilineal (centros de píxel alineados). */
export function resizeGray(
  src: Uint8Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(dw * dh);
  const sx = sw / dw;
  const sy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      const a = src[y0 * sw + x0]! * (1 - tx) + src[y0 * sw + x1]! * tx;
      const b = src[y1 * sw + x0]! * (1 - tx) + src[y1 * sw + x1]! * tx;
      out[y * dw + x] = Math.round(a * (1 - ty) + b * ty);
    }
  }
  return out;
}

/** Promedio en ventana cuadrada (2r+1)² con sumas acumuladas, O(n). En los bordes promedia lo que hay. */
export function boxMean(a: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(a.length);
  const out = new Float32Array(a.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    let cnt = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) {
      sum += a[row + x]!;
      cnt++;
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / cnt;
      const add = x + r + 1;
      const rem = x - r;
      if (add < w) {
        sum += a[row + add]!;
        cnt++;
      }
      if (rem >= 0) {
        sum -= a[row + rem]!;
        cnt--;
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    let cnt = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) {
      sum += tmp[y * w + x]!;
      cnt++;
    }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / cnt;
      const add = y + r + 1;
      const rem = y - r;
      if (add < h) {
        sum += tmp[add * w + x]!;
        cnt++;
      }
      if (rem >= 0) {
        sum -= tmp[rem * w + x]!;
        cnt--;
      }
    }
  }
  return out;
}

/** Radio del filtro guiado según el tamaño de la imagen guía. */
export const guideRadius = (w: number, h: number): number => Math.max(2, Math.round(Math.max(w, h) / 170));

/**
 * Filtro guiado (He et al.): pega la máscara p a los bordes reales de la foto (guía RGBA, en grises).
 * p y guide tienen el mismo tamaño w×h.
 */
export function guidedFilter(
  p0: Uint8Array,
  guide: ArrayLike<number>,
  w: number,
  h: number,
  r: number,
  eps = 1e-3,
): Uint8Array<ArrayBuffer> {
  const n = w * h;
  const I = new Float32Array(n);
  const p = new Float32Array(n);
  const II = new Float32Array(n);
  const Ip = new Float32Array(n);
  for (let k = 0, i = 0; k < n; k++, i += 4) {
    const v = (guide[i]! * 0.299 + guide[i + 1]! * 0.587 + guide[i + 2]! * 0.114) / 255;
    const q = p0[k]! / 255;
    I[k] = v;
    p[k] = q;
    II[k] = v * v;
    Ip[k] = v * q;
  }
  const mI = boxMean(I, w, h, r);
  const mp = boxMean(p, w, h, r);
  const mII = boxMean(II, w, h, r);
  const mIp = boxMean(Ip, w, h, r);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const varI = mII[k]! - mI[k]! * mI[k]!;
    const cov = mIp[k]! - mI[k]! * mp[k]!;
    A[k] = cov / (varI + eps);
    B[k] = mp[k]! - A[k]! * mI[k]!;
  }
  const mA = boxMean(A, w, h, r);
  const mB = boxMean(B, w, h, r);
  const out = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const q = Math.max(0, Math.min(1, mA[k]! * I[k]! + mB[k]!));
    out[k] = Math.round(q * 255);
  }
  return out;
}

/** Máximo (dilatar) o mínimo (erosionar) en una dirección, O(n) con el algoritmo de van Herk/Gil-Werman. */
function minMax1D(
  src: Uint8Array,
  dst: Uint8Array,
  w: number,
  h: number,
  r: number,
  horizontal: boolean,
  isMax: boolean,
): void {
  const len = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const size = 2 * r + 1;
  const pad = len + 2 * r;
  const g = new Uint8Array(pad);
  const hh = new Uint8Array(pad);
  const line = new Uint8Array(pad);
  const fill = isMax ? 0 : 255;
  const op = isMax ? (a: number, b: number) => (a > b ? a : b) : (a: number, b: number) => (a < b ? a : b);
  for (let l = 0; l < lines; l++) {
    line.fill(fill);
    for (let i = 0; i < len; i++) line[i + r] = src[horizontal ? l * w + i : i * w + l]!;
    for (let i = 0; i < pad; i++) g[i] = i % size === 0 ? line[i]! : op(g[i - 1]!, line[i]!);
    for (let i = pad - 1; i >= 0; i--)
      hh[i] = i === pad - 1 || (i + 1) % size === 0 ? line[i]! : op(hh[i + 1]!, line[i]!);
    for (let i = 0; i < len; i++) {
      // ventana [i, i + 2r] en coordenadas con relleno
      dst[horizontal ? l * w + i : i * w + l] = op(hh[i]!, g[Math.min(pad - 1, i + 2 * r)]!);
    }
  }
}

/** Dilata (r > 0) o erosiona (r < 0) una máscara gris con una ventana cuadrada de lado 2|r|+1. */
export function growShrink(a: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const rr = Math.round(Math.abs(r));
  if (rr < 1) return a;
  const tmp = new Uint8Array(a.length);
  const out = new Uint8Array(a.length);
  minMax1D(a, tmp, w, h, rr, true, r > 0);
  minMax1D(tmp, out, w, h, rr, false, r > 0);
  return out;
}

/** Desenfoque de caja separable (3 pasadas ≈ gaussiano). Devuelve un arreglo nuevo. */
export function boxBlur(a: ArrayLike<number>, w: number, h: number, r: number): Float32Array {
  const f = Float32Array.from(a);
  if (r < 1) return f;
  const tmp = new Float32Array(f.length);
  const inv = 1 / (2 * r + 1);
  const pass = (src: Float32Array, dst: Float32Array, horizontal: boolean) => {
    const len = horizontal ? w : h;
    const lines = horizontal ? h : w;
    for (let l = 0; l < lines; l++) {
      const at = (i: number) => {
        const j = Math.min(len - 1, Math.max(0, i));
        return src[horizontal ? l * w + j : j * w + l]!;
      };
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < len; i++) {
        dst[horizontal ? l * w + i : i * w + l] = sum * inv;
        sum += at(i + r + 1) - at(i - r);
      }
    }
  };
  for (let k = 0; k < 3; k++) {
    pass(f, tmp, true);
    pass(tmp, f, false);
  }
  return f;
}

/**
 * Limpia la máscara del sujeto: saca la bruma del borde y los restos sueltos o dudosos (un pedazo de bandera
 * detrás de una persona). Se quedan la mancha principal y las que midan al menos `keep` de ella.
 */
export function cleanSubject(
  gray: Uint8Array,
  w: number,
  h: number,
  soft: number,
  keep = 0.05,
): Uint8Array<ArrayBuffer> {
  const label = new Int32Array(w * h);
  const areas = [0];
  const stack: number[] = [];
  for (let s = 0; s < label.length; s++) {
    if (label[s] || gray[s]! < 128) continue;
    const id = areas.length;
    let n = 0;
    label[s] = id;
    stack.push(s);
    const visit = (i: number) => {
      if (label[i] || gray[i]! < 128) return;
      label[i] = id;
      stack.push(i);
    };
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      n++;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < w * (h - 1)) visit(i + w);
    }
    areas.push(n);
  }
  const min = keep * areas.reduce((a, b) => Math.max(a, b), 0);
  const core = Uint8Array.from(label, (l) => (l && areas[l]! >= min ? 255 : 0));
  // Lo semitransparente (pelo, borde suave) vale solo pegado a una mancha que se queda.
  const near = growShrink(core, w, h, soft);
  return Uint8Array.from(gray, (v, i) => {
    if (!near[i] || (label[i] && !core[i])) return 0;
    const t = Math.max(0, Math.min(1, (v / 255 - 0.12) / 0.76));
    return Math.round(t * t * (3 - 2 * t) * 255);
  });
}

export interface RefineOptions {
  /** 0..1: lo que está por debajo pasa a transparente (limpia halos); 0 = sin cambio. */
  threshold?: number;
  /** Píxeles para agrandar (+) o achicar (−) el borde. */
  expand?: number;
  /** Radio de suavizado del borde en píxeles. */
  feather?: number;
}

/** Refina una máscara gris: umbral → agrandar/achicar → suavizar. Devuelve un arreglo nuevo. */
export function refineMaskData(
  gray: Uint8Array,
  w: number,
  h: number,
  { threshold = 0, expand = 0, feather = 0 }: RefineOptions = {},
): Uint8Array {
  let a: Uint8Array = Uint8Array.from(gray);
  if (threshold > 0) {
    const t = Math.min(0.98, threshold) * 255;
    const k = 255 / (255 - t);
    for (let p = 0; p < a.length; p++) a[p] = a[p]! <= t ? 0 : Math.min(255, Math.round((a[p]! - t) * k));
  }
  a = growShrink(a, w, h, expand);
  const fr = Math.round(feather / 2); // 3 pasadas de caja ≈ radio total feather·1.5
  if (fr < 1) return a;
  const f = boxBlur(a, w, h, fr);
  const out = new Uint8Array(f.length);
  for (let p = 0; p < f.length; p++) out[p] = f[p]! | 0;
  return out;
}

/** Máscara gris → RGBA opaco en escala de grises. */
export function grayToRGBA(gray: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(gray.length * 4);
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    const v = gray[p]!;
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
}

/** Canal rojo de un RGBA → máscara gris. */
export function rgbaToGray(rgba: ArrayLike<number>): Uint8Array {
  const n = rgba.length / 4;
  const out = new Uint8Array(n);
  for (let p = 0; p < n; p++) out[p] = rgba[p * 4]!;
  return out;
}

/** Convierte RGBA gris (opaco) en blanco con alfa = gris, en el mismo arreglo. */
export function grayToAlphaInPlace(rgba: Uint8ClampedArray): void {
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i + 3] = rgba[i]!;
    rgba[i] = rgba[i + 1] = rgba[i + 2] = 255;
  }
}

/** Desenfoca un RGBA (los 3 canales de color) y lo deja opaco, en el mismo arreglo. */
export function blurRGBAInPlace(rgba: Uint8ClampedArray, w: number, h: number, r: number): void {
  const n = w * h;
  const chan = new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    for (let p = 0; p < n; p++) chan[p] = rgba[p * 4 + c]!;
    const b = boxBlur(chan, w, h, r);
    for (let p = 0; p < n; p++) rgba[p * 4 + c] = b[p]!;
  }
  for (let p = 0; p < n; p++) rgba[p * 4 + 3] = 255;
}

/** Tamaño reducido para que el lado mayor no pase de maxSide. */
export function fitSize(w: number, h: number, maxSide: number): [number, number] {
  const s = Math.min(1, maxSide / Math.max(w, h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

const mbText = (bytes: number): string =>
  (Math.round((bytes / 1048576) * 10) / 10).toFixed(1).replace('.', ',');

/** Texto de la pantalla de espera mientras se descarga el modelo (solo pasa la primera vez). */
export function downloadLabel(got: number, total: number): string {
  const of = total > got ? ` de ${mbText(total)}` : '';
  return `Descargando el modelo de IA: ${mbText(got)}${of} MB. Es solo la primera vez; después va más rápido.`;
}

/** Texto base64 → bytes. */
export function decodeBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Mensaje claro para errores de la IA. */
export function friendlyMessage(raw: string, { offline = false } = {}): string {
  if (/HTTP|fetch|NetworkError|load/i.test(raw))
    return offline
      ? 'Estás sin conexión. La primera vez hace falta internet para descargar el modelo de IA (unos 4,5 MB).'
      : 'No se pudo cargar el modelo de IA. Revisá la conexión y probá de nuevo.';
  if (/wasm|WebAssembly|CompileError|memory/i.test(raw))
    return 'Este navegador no pudo iniciar el motor de IA (WebAssembly). Probá con otro navegador o cerrá otras pestañas.';
  return 'No se pudo quitar el fondo.';
}
