import { changedPixels, contextArea } from './erase';
import { fillEnclosed } from './marks';

it('rodear un objeto marca también lo de adentro, y un trazo abierto no', () => {
  const ring = new Uint8Array(49);
  for (let i = 1; i < 6; i++) ring[7 + i] = ring[35 + i] = ring[i * 7 + 1] = ring[i * 7 + 5] = 1;
  const open = ring.slice();
  open[7 + 3] = 0;
  expect(fillEnclosed(ring, 7, 7)).toBe(true);
  expect(ring[3 * 7 + 3]).toBe(1);
  expect(ring[0]).toBe(0);
  expect(fillEnclosed(open, 7, 7)).toBe(false);
});

it('changedPixels encuentra también los que quedaron transparentes', () => {
  const a = new Uint8ClampedArray(4 * 4).fill(255);
  const b = a.slice();
  b.fill(0, 8, 12);
  expect(changedPixels(a, b, 2)).toEqual({
    map: new Uint8Array([0, 0, 1, 0]),
    box: { x: 0, y: 1, w: 1, h: 1 },
  });
  expect(changedPixels(a, a, 2)).toBeNull();
});

it('contextArea deja lugar para el contexto sin salirse del documento', () => {
  expect(contextArea({ x: 10, y: 10, w: 20, h: 20 }, { x: 0, y: 0, w: 4000, h: 300 })).toEqual({
    x: 0,
    y: 0,
    w: 542,
    h: 300,
  });
});
