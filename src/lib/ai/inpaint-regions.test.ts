import {
  AI_SIDE,
  MAX_REGIONS,
  components,
  featherPatch,
  findTwins,
  lowHole,
  lowSize,
  matchColor,
  modelInput,
  planCrop,
  planRegions,
  resizeRGB,
  takeOutput,
  transparency,
  upscale,
} from './inpaint-regions';

function boxes(w: number, h: number, ...list: [number, number, number, number][]): Uint8Array {
  const m = new Uint8Array(w * h);
  for (const [x, y, bw, bh] of list) for (let j = y; j < y + bh; j++) m.fill(1, j * w + x, j * w + x + bw);
  return m;
}
const flat = (n: number, v: number) => new Float32Array(n * 3).fill(v);

describe('zonas', () => {
  it('separa manchas lejanas y da su rectángulo exacto', () => {
    const m = boxes(2000, 1000, [100, 100, 200, 300], [1500, 600, 250, 100]);
    expect(components(m, 2000, 1000)).toHaveLength(2);
    expect(planRegions(m, 2000, 1000)).toContainEqual({ x0: 100, y0: 100, x1: 299, y1: 399 });
  });
  it('junta las que entran holgadas en un solo recorte', () => {
    expect(planRegions(boxes(2000, 1000, [100, 100, 40, 40], [200, 120, 40, 40]), 2000, 1000)).toHaveLength(
      1,
    );
  });
  it('parte un cable largo sin perder ningún píxel', () => {
    const m = boxes(3000, 1000, [0, 500, 3000, 20]);
    const r = planRegions(m, 3000, 1000);
    expect(r.length).toBeGreaterThan(1);
    expect(r.reduce((s, b) => s + (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1), 0)).toBe(3000 * 20);
  });
  it('no pasa del máximo aunque haya muchas manchas', () => {
    const list = Array.from(
      { length: 12 },
      (_, i) => [i * 400, 100, 90, 300] as [number, number, number, number],
    );
    expect(planRegions(boxes(5000, 600, ...list), 5000, 600).length).toBeLessThanOrEqual(MAX_REGIONS);
  });
  it('el recorte tiene contexto, queda adentro de la foto y contiene el hueco', () => {
    const c = planCrop({ x0: 0, y0: 900, x1: 399, y1: 1299 }, 4000, 3000);
    expect(c.w).toBe(1040);
    expect(c.x).toBe(0);
    expect(c.y).toBeLessThan(900);
    expect(c.y + c.h).toBeGreaterThan(1300);
    expect(planCrop({ x0: 5, y0: 5, x1: 9, y1: 9 }, 300, 200)).toEqual({ x: 0, y: 0, w: 300, h: 200 });
  });
});

describe('tamaños', () => {
  it('achica promediando y respeta la proporción', () => {
    const px = new Uint8ClampedArray([
      0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255, 100, 100, 100, 255,
    ]);
    expect(resizeRGB(px, 4, 1, 2, 1)[0]).toBeCloseTo(50);
    expect(lowSize(2000, 1000)).toEqual([512, 256]);
  });
  it('un píxel marcado alcanza para que el punto chico sea hueco', () => {
    expect([...lowHole(boxes(8, 8, [5, 1, 1, 1]), 8, 8, 2, 2)]).toEqual([0, 1, 0, 0]);
  });
});

describe('modelo', () => {
  it('arma máscara y color, y tapa lo que hay en el hueco', () => {
    const t = modelInput(
      flat(AI_SIDE * AI_SIDE, 255),
      boxes(AI_SIDE, AI_SIDE, [0, 0, 1, 1]),
      AI_SIDE,
      AI_SIDE,
    );
    const n = AI_SIDE * AI_SIDE;
    expect([t[0], t[1], t[n], t[n + 1]]).toEqual([-0.5, 0.5, 0, 1]);
  });
  it('de la salida solo se usa el hueco', () => {
    const low = flat(4, 10);
    takeOutput(low, new Uint8Array([0, 1, 0, 0]), 2, 2, new Float32Array(3 * AI_SIDE * AI_SIDE));
    expect(low[0]).toBe(10);
    expect(low[3]).toBeCloseTo(127.5);
  });
});

describe('color', () => {
  it('corrige un relleno corrido de tono en la costura y no toca lo de afuera', () => {
    const [w, h] = [80, 80];
    const hole = boxes(w, h, [25, 25, 30, 30]);
    const low = flat(w * h, 100);
    for (let i = 0; i < hole.length; i++) if (hole[i]) low.fill(110, i * 3, i * 3 + 3);
    matchColor(low, hole, w, h);
    expect(low[(40 * w + 26) * 3]).toBeGreaterThan(98);
    expect(low[(40 * w + 26) * 3]).toBeLessThan(103);
    expect(low[(40 * w + 10) * 3]).toBe(100);
  });
  it('un cambio grande no es un error de color: se deja', () => {
    const [w, h] = [80, 80];
    const hole = boxes(w, h, [25, 25, 30, 30]);
    const low = flat(w * h, 20);
    for (let i = 0; i < hole.length; i++) if (hole[i]) low.fill(220, i * 3, i * 3 + 3);
    matchColor(low, hole, w, h);
    expect(low[(40 * w + 26) * 3]).toBeCloseTo(220);
  });
});

describe('detalle y mezcla', () => {
  it('recupera la textura fina de la foto en el relleno', () => {
    const [w, h] = [256, 256];
    const hi = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) hi.fill((i + ((i / w) | 0)) % 2 ? 140 : 100, i * 4, i * 4 + 3);
    const hole = boxes(w, h, [110, 110, 30, 30]);
    const low = resizeRGB(hi, w, h, 64, 64);
    const lh = lowHole(hole, w, h, 64, 64);
    const area = { x: 100, y: 100, w: 50, h: 50 };
    const out = upscale(hi, hole, w, h, low, 64, 64, findTwins(low, lh, 64, 64), area);
    const at = (x: number, y: number) => (y * area.w + x) * 4;
    expect(Math.abs(out[at(25, 25)]! - out[at(26, 25)]!)).toBeGreaterThan(30);
    expect(out[at(2, 2) + 3]).toBe(0);
  });
  it('el parche es entero sobre la marca, se funde y termina en el margen', () => {
    const [w, h] = [40, 1];
    const p = new Uint8ClampedArray(w * 4).fill(255);
    featherPatch(p, boxes(w, h, [0, 0, 10, 1]), w, h, 8);
    const a = (x: number) => p[x * 4 + 3]!;
    expect(a(9)).toBe(255);
    expect(a(12)).toBe(255);
    expect(a(16)).toBeGreaterThan(0);
    expect(a(16)).toBeLessThan(255);
    expect(a(18)).toBe(0);
  });
  it('mide la transparencia sin contar el hueco', () => {
    const px = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0]);
    expect(transparency(px, new Uint8Array([1, 0, 0]))).toBe(0.5);
  });
});
