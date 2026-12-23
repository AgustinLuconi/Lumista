// Descargar un archivo. Dentro de Claude se pide permiso al visor; afuera es una descarga común.
import { uiActions } from '@/core/store';

type Downloads = { save(r: { filename: string; data: Blob | string }): Promise<unknown> };

export async function saveFile(data: Blob, filename: string): Promise<boolean> {
  try {
    const host = window as Window & { claude?: { use?: (name: string) => Promise<unknown> } };
    const pending = host.claude?.use?.('downloads') as Promise<Downloads | null> | undefined;
    const dl = pending
      ? await Promise.race([pending, new Promise<undefined>((r) => setTimeout(() => r(undefined), 4000))])
      : undefined;
    if (dl) {
      await dl.save({ filename, data });
      uiActions.toast('Archivo guardado', 'ok');
      return true;
    }
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    if (code === 'declined') {
      uiActions.toast('Descarga cancelada');
      return false;
    }
    if (code === 'rate_limited') {
      uiActions.toast('Esperá un momento y probá de nuevo', 'err');
      return false;
    }
    if (code && !['unavailable', 'not_granted', 'capability_disabled', 'capability_removed'].includes(code)) {
      uiActions.toast('No se pudo guardar el archivo', 'err');
      return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(a.href);
  }, 5000);
  uiActions.toast(`Descargado: ${filename}`, 'ok');
  return true;
}
