// Autoguardado: cada cambio se guarda solo en el navegador, y solo se vuelve a escribir lo que cambió.
import { create } from 'zustand';
import { renderThumb } from '@/core/compose';
import { editor, useEditor } from '@/core/editor';
import { uiActions } from '@/core/store';
import type { Doc } from '@/core/types';
import { canvasToBlob, debounce } from '@/core/util';
import { services } from '@/services';
import { bitmapsOf, encodePng, fromJson, toJson } from './project';

export const useSaveState = create<{ state: 'saved' | 'pending' | 'saving' | 'error' }>(() => ({
  state: 'saved',
}));

/** Claves de imágenes ya guardadas de cada proyecto. */
const stored = new Map<string, Set<string>>();
let running: Promise<void> | null = null;
let again = false;
let warned = false;

async function write(doc: Doc): Promise<void> {
  const all = bitmapsOf(doc);
  const have = stored.get(doc.id) ?? new Set<string>();
  const keep = new Set([...all.keys()].filter((k) => have.has(k)));
  const json = toJson(doc);
  const thumb = await canvasToBlob(renderThumb(doc, 320), 'image/webp', 0.8).catch(() => null);
  const images = new Map<string, Blob>();
  // Las claves salen del momento en que se armó el JSON: si se pinta mientras se guarda, habrá otro guardado.
  await Promise.all(
    [...all].filter(([k]) => !keep.has(k)).map(async ([k, b]) => void images.set(k, await encodePng(b))),
  );
  await services.projects.save(
    {
      id: doc.id,
      name: doc.name,
      updatedAt: Date.now(),
      width: doc.width,
      height: doc.height,
      thumb,
      json,
      images,
    },
    keep,
  );
  stored.set(doc.id, new Set(all.keys()));
}

/** Guarda ya. Si había un guardado en curso, espera y hace otro con lo último. */
export async function saveNow(): Promise<void> {
  schedule.cancel();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      const { doc } = editor.state;
      if (!doc) break;
      useSaveState.setState({ state: 'saving' });
      try {
        await write(doc);
        if (!again) useSaveState.setState({ state: 'saved' });
      } catch (e) {
        console.error(e);
        useSaveState.setState({ state: 'error' });
        if (!warned)
          uiActions.toast(
            'No se pudo guardar en este navegador. Descargá el proyecto para no perderlo.',
            'err',
          );
        warned = true;
        break;
      }
    } while (again);
  })();
  try {
    await running;
  } finally {
    running = null;
  }
}

const schedule = debounce(() => void saveNow(), 1500);

export function startAutosave(): void {
  useEditor.subscribe((s, p) => {
    // Escribir un paso provisorio (mover sin soltar) no cuenta: solo cambios del documento.
    if (!s.doc || s.rev === p.rev || s.doc.id !== p.doc?.id) return;
    if (useSaveState.getState().state !== 'saving') useSaveState.setState({ state: 'pending' });
    schedule();
  });
  const hide = () => {
    if (useSaveState.getState().state === 'pending') void saveNow();
  };
  addEventListener('pagehide', hide);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hide();
  });
  addEventListener('beforeunload', (e) => {
    const { state } = useSaveState.getState();
    if (state === 'saved' || !editor.hasDoc) return;
    void saveNow();
    e.preventDefault();
  });
}

const LAST = 'lumista-ultimo';
export const rememberLast = (id: string | null): void => {
  try {
    if (id) localStorage.setItem(LAST, id);
    else localStorage.removeItem(LAST);
  } catch {
    // Sin almacenamiento: al volver se muestra el inicio.
  }
};

/** Abre un documento recién creado y lo guarda. */
export async function openDoc(doc: Doc): Promise<void> {
  await closeProject();
  editor.open(doc);
  rememberLast(doc.id);
  await saveNow();
}

export async function openProject(id: string): Promise<boolean> {
  await closeProject();
  const p = await services.projects.load(id);
  if (!p) return false;
  const doc = await fromJson(p.json, p.images);
  // Los bitmaps recién leídos tienen claves nuevas: se anotan como sin guardar y el primer cambio los reescribe.
  editor.open({ ...doc, id });
  rememberLast(id);
  useSaveState.setState({ state: 'saved' });
  return true;
}

/** Guarda lo pendiente y vuelve al inicio. */
export async function closeProject(): Promise<void> {
  if (!editor.hasDoc) return;
  editor.settle();
  if (useSaveState.getState().state !== 'saved') await saveNow();
  editor.close();
  rememberLast(null);
}

export async function restoreLast(): Promise<void> {
  try {
    const id = localStorage.getItem(LAST);
    if (id && !(await openProject(id))) rememberLast(null);
  } catch (e) {
    console.error(e);
    rememberLast(null);
  }
}
