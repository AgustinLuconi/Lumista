import {
  MODEL_SIZE,
  blurRGBAInPlace,
  boxBlur,
  boxMean,
  cleanSubject,
  decodeBase64,
  downloadLabel,
  fitSize,
  friendlyMessage,
  grayToAlphaInPlace,
  grayToRGBA,
  growShrink,
  guideRadius,
  guidedFilter,
  normalizePrediction,
  refineMaskData,
  resizeGray,
  rgbaToGray,
  toTensorData,
} from './mask';

/** Máscara w×h con un cuadrado blanco [x0, x1) × [y0, y1). */
function square(w: number, h: number, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const a = new Uint8Array(w * h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * w + x] = 255;
  return a;
}
const count = (a: Uint8Array, min = 128) => a.reduce((n, v) => n + (v >= min ? 1 : 0), 0);

describe('toTensorData', () => {
  it('normaliza dividiendo por el máximo y aplica media/desvío de ImageNet en orden NCHW', () => {
    const rgba = new Uint8ClampedArray([200, 100, 0, 255, 0, 0, 0, 255]);
    const t = toTensorData(rgba);
    expect(t).toHaveLength(6);
    expect(t[0]).toBeCloseTo((1 - 0.485) / 0.229, 5); // R del píxel 0
    expect(t[1]).toBeCloseTo((0 - 0.485) / 0.229, 5); // R del píxel 1
    expect(t[2]).toBeCloseTo((0.5 - 0.456) / 0.224, 5); // G del píxel 0
    expect(t[4]).toBeCloseTo((0 - 0.406) / 0.225, 5); // B del píxel 0
  });
  it('no divide por cero con una imagen negra', () => {
    const t = toTensorData(new Uint8ClampedArray(4 * 4));
    expect(t.every(Number.isFinite)).toBe(true);
  });
  it('el modelo usa entradas de 320 px', () => expect(MODEL_SIZE).toBe(320));
});

describe('normalizePrediction', () => {
  it('lleva el mínimo a 0 y el máximo a 255', () => {
    expect([...normalizePrediction([1, 5, 3])]).toEqual([0, 255, 128]);
  });
  it('una predicción constante queda en 0', () => {
    expect([...normalizePrediction([0.5, 0.5])]).toEqual([0, 0]);
  });
});

describe('resizeGray', () => {
  it('agranda y achica conservando valores uniformes', () => {
    const up = resizeGray(new Uint8Array(4).fill(200), 2, 2, 7, 5);
    expect(up).toHaveLength(35);
    expect(up.every((v) => v === 200)).toBe(true);
  });
  it('interpola entre píxeles', () => {
    const out = resizeGray(new Uint8Array([0, 255]), 2, 1, 4, 1);
    expect(out[0]).toBe(0);
    expect(out[3]).toBe(255);
    expect(out[1]).toBeGreaterThan(0);
    expect(out[1]).toBeLessThan(out[2]!);
  });
});

describe('boxMean y boxBlur', () => {
  it('el promedio de una constante es la constante, también en los bordes', () => {
    const m = boxMean(new Float32Array(30).fill(3), 6, 5, 2);
    expect(m.every((v) => Math.abs(v - 3) < 1e-5)).toBe(true);
  });
  it('el desenfoque conserva la suma aproximada y suaviza un punto', () => {
    const a = new Float32Array(11 * 11);
    a[5 * 11 + 5] = 121;
    const b = boxBlur(a, 11, 11, 1);
    expect(b[5 * 11 + 5]).toBeLessThan(121);
    expect(b[5 * 11 + 6]).toBeGreaterThan(0);
    expect(b.reduce((s, v) => s + v, 0)).toBeCloseTo(121, 0);
  });
  it('radio 0 devuelve una copia', () => {
    const a = new Uint8Array([1, 2, 3]);
    expect([...boxBlur(a, 3, 1, 0)]).toEqual([1, 2, 3]);
  });
});

describe('growShrink', () => {
  const m = square(20, 20, 5, 5, 15, 15); // 10×10 = 100 px
  it('dilata con r positivo', () => expect(count(growShrink(m, 20, 20, 2))).toBe(14 * 14));
  it('erosiona con r negativo', () => expect(count(growShrink(m, 20, 20, -2))).toBe(6 * 6));
  it('r = 0 no cambia nada', () => expect(growShrink(m, 20, 20, 0)).toBe(m));
});

describe('refineMaskData', () => {
  it('sin opciones devuelve una copia igual', () => {
    const m = square(8, 8, 2, 2, 6, 6);
    const r = refineMaskData(m, 8, 8);
    expect(r).not.toBe(m);
    expect([...r]).toEqual([...m]);
  });
  it('el umbral corta lo tenue y reestira el resto', () => {
    const r = refineMaskData(new Uint8Array([50, 128, 255]), 3, 1, { threshold: 0.5 });
    expect(r[0]).toBe(0);
    expect(r[1]).toBeLessThan(10);
    expect(r[2]).toBe(255);
  });
  it('suavizar crea valores intermedios en el borde', () => {
    const r = refineMaskData(square(20, 20, 5, 5, 15, 15), 20, 20, { feather: 4 });
    const edge = r[10 * 20 + 5]!;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
  });
  it('agrandar suma superficie', () => {
    const m = square(20, 20, 5, 5, 15, 15);
    expect(count(refineMaskData(m, 20, 20, { expand: 3 }))).toBeGreaterThan(count(m));
  });
});

describe('cleanSubject', () => {
  it('deja el sujeto y saca la bruma, lo dudoso y los restos chicos', () => {
    const m = square(60, 60, 10, 10, 40, 40);
    for (let i = 0; i < m.length; i++) if (!m[i]) m[i] = 15; // bruma
    m[25 * 60 + 40] = 130; // borde suave
    m[25 * 60 + 41] = 90;
    for (let x = 50; x < 54; x++) m[55 * 60 + x] = 255; // resto suelto
    m[5 * 60 + 55] = 120; // dudoso, lejos
    const r = cleanSubject(m, 60, 60, 3);
    expect(r[25 * 60 + 25]).toBe(255);
    expect(r[25 * 60 + 41]).toBeGreaterThan(20);
    expect([r[0], r[55 * 60 + 51], r[5 * 60 + 55]]).toEqual([0, 0, 0]);
  });
  it('conserva a dos personas', () => {
    const m = square(80, 40, 5, 5, 30, 35);
    for (let y = 10; y < 25; y++) m.fill(255, y * 80 + 50, y * 80 + 65);
    expect(cleanSubject(m, 80, 40, 3)[15 * 80 + 55]).toBe(255);
  });
});

describe('guidedFilter', () => {
  it('pega el borde difuso de la máscara al borde nítido de la foto', () => {
    const w = 40;
    const h = 10;
    // Foto: mitad izquierda negra, derecha blanca. Máscara: rampa suave alrededor del centro.
    const guide = new Uint8ClampedArray(w * h * 4);
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = x >= 20 ? 255 : 0;
        guide.set([v, v, v, 255], (y * w + x) * 4);
        mask[y * w + x] = Math.max(0, Math.min(255, Math.round(((x - 14) / 12) * 255)));
      }
    const out = guidedFilter(mask, guide, w, h, 3, 1e-4);
    expect(out[5 * w + 17]!).toBeLessThan(mask[5 * w + 17]!); // antes del borde baja
    expect(out[5 * w + 22]!).toBeGreaterThan(mask[5 * w + 22]!); // después del borde sube
  });
  it('el radio crece con el tamaño', () => {
    expect(guideRadius(100, 100)).toBe(2);
    expect(guideRadius(1024, 768)).toBe(6);
  });
});

describe('conversiones', () => {
  it('gris ↔ RGBA', () => {
    const rgba = grayToRGBA(new Uint8Array([10, 200]));
    expect([...rgba]).toEqual([10, 10, 10, 255, 200, 200, 200, 255]);
    expect([...rgbaToGray(rgba)]).toEqual([10, 200]);
    grayToAlphaInPlace(rgba);
    expect([...rgba]).toEqual([255, 255, 255, 10, 255, 255, 255, 200]);
  });
  it('desenfocar RGBA deja la imagen opaca', () => {
    const rgba = new Uint8ClampedArray(3 * 3 * 4);
    rgba.set([255, 0, 0, 0], 4 * 4);
    blurRGBAInPlace(rgba, 3, 3, 1);
    expect(rgba[3]).toBe(255);
    expect(rgba[0]).toBeGreaterThan(0);
  });
  it('fitSize achica al lado máximo sin agrandar', () => {
    expect(fitSize(2048, 1024, 1024)).toEqual([1024, 512]);
    expect(fitSize(300, 200, 1024)).toEqual([300, 200]);
  });
  it('decodeBase64', () => {
    expect([...decodeBase64(' AQID\n')]).toEqual([1, 2, 3]);
  });
  it('mensajes de error en castellano', () => {
    expect(friendlyMessage('HTTP 404')).toMatch(/cargar el modelo/);
    expect(friendlyMessage('WebAssembly.instantiate failed')).toMatch(/WebAssembly/);
    expect(friendlyMessage('otra cosa')).toBe('No se pudo quitar el fondo.');
    expect(friendlyMessage('Failed to fetch', { offline: true })).toMatch(/sin conexión/);
    expect(friendlyMessage('WebAssembly', { offline: true })).toMatch(/WebAssembly/);
  });
  it('texto de la descarga del modelo: avance y aviso de que es solo la primera vez', () => {
    const t = downloadLabel(1.25 * 1048576, 4_574_861);
    expect(t).toBe(
      'Descargando el modelo de IA: 1,3 de 4,4 MB. Es solo la primera vez; después va más rápido.',
    );
    expect(downloadLabel(5 * 1048576, 4 * 1048576)).toMatch(/^Descargando el modelo de IA: 5,0 MB\./);
  });
});
