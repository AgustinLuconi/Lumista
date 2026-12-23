// Codifica PNG fuera del hilo principal (una foto de 24 MP tarda segundos).
self.onmessage = async (e: MessageEvent<{ id: number; img: ImageBitmap }>) => {
  const { id, img } = e.data;
  try {
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext('2d')!.drawImage(img, 0, 0);
    img.close();
    self.postMessage({ id, blob: await c.convertToBlob({ type: 'image/png' }) });
  } catch {
    self.postMessage({ id });
  }
};
