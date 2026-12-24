import type { CSSProperties } from 'react';

/** Parte llena de un deslizador con la clase `range` (0 a 1), corregida por el ancho de la perilla. */
export const rangeFill = (p: number): CSSProperties =>
  ({ '--p': `calc(10px + (100% - 20px) * ${p})` }) as CSSProperties;
