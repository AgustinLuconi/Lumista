// Rutas de archivos estáticos (public/). Son absolutas para poder pasarlas a Web Workers.

/** URL absoluta de un archivo de public/, p. ej. assetUrl('models/u2netp.onnx'). */
export function assetUrl(path: string): string {
  return new URL(import.meta.env.BASE_URL + path, document.baseURI).href;
}

/**
 * Algunos hostings (como las páginas de Claude) no sirven archivos .onnx.
 * Con VITE_MODEL_BASE64=1 el modelo se publica como texto base64 (models/<nombre>.b64.txt).
 */
export const MODELS_AS_BASE64 = import.meta.env.VITE_MODEL_BASE64 === '1';

export function modelUrl(file: string): string {
  return assetUrl(`models/${file}${MODELS_AS_BASE64 ? '.b64.txt' : ''}`);
}
