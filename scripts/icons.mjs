// Genera los íconos de la app a partir de public/logo.svg. Se corre a mano cuando cambia el logo:
// CHROME_PATH=/ruta/al/chrome node scripts/icons.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const svg = readFileSync('public/logo.svg', 'utf8');
const square = svg.replace('rx="16"', 'rx="0"');
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await b.newPage();
for (const [file, size, art, pad] of [
  ['icon-192', 192, svg, 0],
  ['icon-512', 512, svg, 0],
  ['icon-maskable-512', 512, square, 0.1],
  ['apple-touch-icon', 180, square, 0.04],
]) {
  await page.setViewportSize({ width: size, height: size });
  // Con margen, el degradado sigue hasta el borde y solo se achica el dibujo.
  const inner = pad
    ? art
        .replace(
          '<path fill="#fff"',
          `<g transform="translate(${64 * pad} ${64 * pad}) scale(${1 - 2 * pad})"><path fill="#fff"`,
        )
        .replace('</svg>', '</g></svg>')
    : art;
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${inner}`);
  await page.screenshot({ path: `public/icons/${file}.png`, omitBackground: true });
}
await page.setViewportSize({ width: 1200, height: 630 });
await b.close();
