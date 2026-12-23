// Aclarar, oscurecer y saturar: curvas suaves que llegan al blanco y al negro sin cortarse de golpe.
export type LightKind = 'dodge' | 'burn' | 'saturate' | 'desaturate';
export type ToneRange = 'shadows' | 'mids' | 'highlights';

/** Luminosidad nueva (0..1) para el pincel al 100 %. Todas las curvas son crecientes: no invierten tonos. */
export function toneCurve(l: number, kind: 'dodge' | 'burn', range: ToneRange): number {
  const d = 1 - l;
  if (kind === 'dodge')
    return (
      l +
      (range === 'mids' ? l * d : range === 'shadows' ? 0.25 * d * d * Math.min(1, 0.2 + 4 * l) : l * l * d)
    );
  return l - (range === 'mids' ? l * d : range === 'shadows' ? d * d * l : 0.25 * l * l);
}

/** Aplica el efecto al 100 % sobre píxeles RGBA, en el lugar. No cambia la transparencia. */
export function applyLight(px: Uint8ClampedArray, kind: LightKind, range: ToneRange): void {
  const lut = new Float32Array(1021);
  if (kind === 'dodge' || kind === 'burn')
    for (let i = 0; i <= 1020; i++) lut[i] = toneCurve(i / 1020, kind, range) * 255;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const r = px[i]!;
    const g = px[i + 1]!;
    const b = px[i + 2]!;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    let k: number;
    let to = l;
    if (kind === 'dodge' || kind === 'burn') {
      to = lut[Math.round(l * 4)]!;
      // Multiplicar mantiene el matiz; en lo casi negro el resto se suma como gris.
      k = Math.min(3, to / Math.max(l, 1));
    } else if (kind === 'desaturate') k = 0;
    else {
      const max = Math.max(r, g, b);
      // Lo que ya es intenso sube menos: la piel no se pone naranja.
      k = 1 + 0.9 * (1 - (max ? (max - Math.min(r, g, b)) / max : 0));
    }
    // Diferencia con el gris de esa luminosidad, recortada lo justo para que ningún canal se pase.
    const dr = (r - l) * k;
    const dg = (g - l) * k;
    const db = (b - l) * k;
    const hi = Math.max(dr, dg, db);
    const lo = Math.min(dr, dg, db);
    let s = 1;
    if (to + hi > 255) s = (255 - to) / hi;
    if (to + lo * s < 0) s = -to / lo;
    px[i] = to + dr * s;
    px[i + 1] = to + dg * s;
    px[i + 2] = to + db * s;
  }
}
