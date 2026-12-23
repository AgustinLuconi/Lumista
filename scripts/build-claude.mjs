// Compila una versión para ver la app dentro de Claude, donde no se sirven archivos .onnx:
// el modelo se copia como texto base64 y la app lo lee así (VITE_MODEL_BASE64=1).
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = 'dist-claude';
execSync(`npx vite build --outDir ${out} --emptyOutDir`, {
  stdio: 'inherit',
  env: { ...process.env, VITE_MODEL_BASE64: '1', VITE_NO_SERVICE_WORKER: '1' },
});
const models = join(out, 'models');
for (const f of readdirSync(models).filter((f) => f.endsWith('.onnx'))) {
  writeFileSync(join(models, `${f}.b64.txt`), readFileSync(join(models, f)).toString('base64'));
  rmSync(join(models, f));
}
// Sin service worker: dentro de Claude la app corre en un iframe.
for (const f of readdirSync(out).filter((f) => /^(sw|workbox-).*\.js(\.map)?$/.test(f))) rmSync(join(out, f));
for (const f of readdirSync(out, { recursive: true }).filter((f) => String(f).endsWith('.map')))
  rmSync(join(out, String(f)));
console.log(`Listo: ${out}/`);
