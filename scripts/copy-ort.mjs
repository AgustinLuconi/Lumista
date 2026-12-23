// Copia los archivos wasm de ONNX Runtime Web a public/ort/ para que Vite los sirva tal cual.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'onnxruntime-web', 'dist');
const dest = join(root, 'public', 'ort');
if (!existsSync(src)) process.exit(0);
mkdirSync(dest, { recursive: true });
for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs'])
  cpSync(join(src, f), join(dest, f));
console.log('ONNX Runtime wasm copiado a public/ort/');
