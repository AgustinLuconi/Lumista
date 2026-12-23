// Autoguardado: cada cambio se guarda solo en el navegador, y solo se vuelve a escribir lo que cambió.
import { create } from 'zustand';
import { renderThumb } from '@/core/compose';
import { editor, useEditor } from '@/core/editor';
import { uiActions, useUI } from '@/core/store';
import type { Doc } from '@/core/types';
import { canvasToBlob, debounce, uid } from '@/core/util';
import { services } from '@/services';
import { ProjectConflict } from '@/services/types';
import { bitmapKey, bitmapsOf, encodePng, fromJson, toJson } from './project';

export const useSaveState = create<{ state: 'saved' | 'pending' | 'saving' | 'error' }>(() => ({
  state: 'saved',
}));
const setState = (state: 'saved' | 'pending' | 'saving' | 'error') => useSaveState.setState({ state });

/** Lo que se sabe del proyecto abierto en el almacenamiento. */
interface Stored {
  /** Dónde se guarda. Suele ser el id del documento, salvo que haya habido que pasarlo a una copia. */
  id: string;
  /** Agregado al nombre cuando es una copia. */
  suffix: string;
  /** Claves de imágenes ya guardadas. */
  keys: ReadonlySet<string>;
  /** Versión guardada sobre la que se trabaja (null = todavía no se guardó). */
  base: number | null;
}
let stored: (Stored & { doc: string }) | null = null;
const storedFor = (doc: Doc) =>
  stored?.doc === doc.id
    ? stored
    : (stored = { doc: doc.id, id: doc.id, suffix: '', keys: new Set(), base: null });

let running: Promise<void> | null = null;
let again = false;
let warned = false;
let persisted = false;

/** Guarda el documento. Devuelve false si mientras tanto se pintó y hay que guardar de nuevo. */
async function write(doc: Doc): Promise<boolean> {
  const at = storedFor(doc);
  const all = bitmapsOf(doc);
  const json = toJson(doc);
  let clean = true;
  const thumb = await canvasToBlob(renderThumb(doc, 320), 'image/webp', 0.8).catch(() => null);
  const images = new Map<string, Blob>();
  // De a una: varias fotos grandes a la vez agotan la memoria del celular.
  for (const [k, b] of all) {
    if (at.keys.has(k)) continue;
    // La clave es de cuando se armó el JSON: si se pintó después, esta imagen ya es otra y habrá otro guardado.
    if (bitmapKey(b) !== k) clean = false;
    images.set(k, await encodePng(b));
  }
  const updatedAt = Math.max(Date.now(), (at.base ?? 0) + 1);
  const project = {
    id: at.id,
    name: doc.name + at.suffix,
    updatedAt,
    width: doc.width,
    height: doc.height,
    thumb,
    json,
    images,
  };
  const keep = new Set([...all.keys()].filter((k) => at.keys.has(k)));
  await services.projects.save(project, keep, at.base);
  at.keys = new Set(all.keys());
  at.base = updatedAt;
  return clean;
}

/** Otra pestaña cambió o borró el proyecto: lo de acá se guarda aparte, así no se pierde nada de ninguna. */
function splitCopy(doc: Doc, reason: ProjectConflict['reason']): void {
  const at = storedFor(doc);
  at.keys = new Set();
  at.base = null;
  if (reason === 'gone') return;
  at.id = uid('d');
  at.suffix = ' (copia)';
  rememberLast(at.id);
  void holdProject(at.id);
  uiActions.toast('Este proyecto también se cambió en otra pestaña. Lo de esta quedó guardado como copia.');
}

function saveError(e: unknown): string {
  const full = (e as { name?: string } | null)?.name === 'QuotaExceededError';
  return full
    ? 'No queda lugar para guardar en este navegador. Descargá el proyecto o eliminá alguno viejo.'
    : 'No se pudo guardar en este navegador. Descargá el proyecto para no perderlo.';
}

/** Guarda ya. Si había un guardado en curso, espera y hace otro con lo último. */
export async function saveNow(): Promise<void> {
  schedule.cancel();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let splits = 0;
    do {
      again = false;
      const { doc, rev } = editor.state;
      if (!doc) break;
      setState('saving');
      try {
        const clean = await write(doc);
        warned = false;
        if (again) continue;
        const now = editor.state;
        if (clean && now.rev === rev) setState('saved');
        else if (now.doc?.id === doc.id) {
          // Hubo cambios mientras se guardaba.
          setState('pending');
          schedule();
        }
      } catch (e) {
        if (e instanceof ProjectConflict && splits++ < 3) {
          splitCopy(doc, e.reason);
          again = true;
          continue;
        }
        console.error(e);
        setState('error');
        if (!warned) uiActions.toast(saveError(e), 'err');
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
  if (!persisted && useSaveState.getState().state === 'saved') {
    // Que el navegador no borre los proyectos cuando le falte espacio. Si dice que no, se sigue igual.
    persisted = true;
    void navigator.storage?.persist?.().catch(() => false);
  }
}

const schedule = debounce(() => void saveNow(), 1500);

export function startAutosave(): void {
  useEditor.subscribe((s, p) => {
    // Escribir un paso provisorio (mover sin soltar) no cuenta: solo cambios del documento.
    if (!s.doc || s.rev === p.rev || s.doc.id !== p.doc?.id) return;
    if (useSaveState.getState().state !== 'saving') setState('pending');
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

// ---------- otra pestaña ----------

let release: (() => void) | null = null;
let holdSeq = 0;
/**
 * Marca el proyecto como abierto en esta pestaña hasta cerrarlo. Devuelve false si ya lo tiene otra.
 * Espera un momento porque, al recargar, la página anterior puede tardar en soltarlo.
 */
async function holdProject(id: string | null): Promise<boolean> {
  release?.();
  release = null;
  const mine = ++holdSeq;
  if (!id) return true;
  try {
    if (!navigator.locks) return true;
    return await new Promise<boolean>((resolve) => {
      const wait = new AbortController();
      const timer = setTimeout(() => wait.abort(), 700);
      navigator.locks
        .request(`lumista-${id}`, { signal: wait.signal }, () => {
          clearTimeout(timer);
          resolve(true);
          // Mientras se esperaba se abrió otro.
          if (mine !== holdSeq) return;
          return new Promise<void>((done) => (release = done));
        })
        .catch((e: unknown) => resolve((e as Error).name !== 'AbortError'));
    });
  } catch {
    return true;
  }
}

// ---------- abrir y cerrar ----------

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
export async function openDoc(doc: Doc): Promise<boolean> {
  if (!(await closeProject())) return false;
  editor.open(doc);
  rememberLast(doc.id);
  void holdProject(doc.id);
  await saveNow();
  return true;
}

/** true si se abrió, false si ya no existe, null si la persona prefirió quedarse en el que estaba. */
export async function openProject(id: string, restoring = false): Promise<boolean | null> {
  if (!(await closeProject())) return null;
  const alone = await holdProject(id);
  // Al volver a la app no se abre solo lo que ya está abierto en otra pestaña.
  if (!alone && restoring) return null;
  try {
    const p = await services.projects.load(id);
    if (!p) {
      void holdProject(null);
      return false;
    }
    let missing = 0;
    const doc = await fromJson(p.json, p.images, (n) => (missing = n));
    // El nombre se puede haber cambiado desde el inicio, sin abrir el proyecto.
    const now = { ...doc, id, name: p.name };
    stored = { doc: id, id, suffix: '', keys: new Set(p.images.keys()), base: p.updatedAt };
    editor.open(now);
    rememberLast(id);
    setState('saved');
    if (missing)
      uiActions.toast(
        missing === 1
          ? 'Una capa no se pudo recuperar y quedó vacía.'
          : `${missing} capas no se pudieron recuperar y quedaron vacías.`,
        'err',
      );
    if (!alone)
      uiActions.toast(
        'Este proyecto está abierto en otra pestaña. Si lo cambiás en las dos, se guarda una copia.',
      );
    return true;
  } catch (e) {
    void holdProject(null);
    throw e;
  }
}

/** Pregunta qué hacer cuando lo último no se pudo guardar. true = cerrar igual. */
function confirmLoss(): Promise<boolean> {
  return new Promise((resolve) => {
    const answer = (v: boolean) => (close: () => void) => {
      resolve(v);
      close();
    };
    uiActions.dialog(
      'Hay cambios sin guardar',
      'Este navegador no dejó guardar el proyecto. Si lo cerrás ahora, se pierden los últimos cambios. Para no perderlos, volvé y elegí Exportar → Proyecto.',
      [
        { label: 'Cerrar sin guardar', onClick: answer(true) },
        { label: 'Volver al proyecto', primary: true, onClick: answer(false) },
      ],
    );
    // Cerrar el diálogo de otra forma es quedarse.
    const id = useUI.getState().dialog?.id;
    const off = useUI.subscribe((s) => {
      if (s.dialog?.id === id) return;
      off();
      resolve(false);
    });
  });
}

/** Guarda lo pendiente y vuelve al inicio. false si no se pudo guardar y la persona eligió quedarse. */
export async function closeProject(): Promise<boolean> {
  if (!editor.hasDoc) return true;
  editor.settle();
  if (useSaveState.getState().state !== 'saved') await saveNow();
  // Un cambio que entró justo mientras se guardaba.
  if (useSaveState.getState().state === 'pending') await saveNow();
  if (useSaveState.getState().state === 'error' && !(await confirmLoss())) return false;
  schedule.cancel();
  editor.close();
  setState('saved');
  stored = null;
  rememberLast(null);
  void holdProject(null);
  return true;
}

export async function restoreLast(): Promise<void> {
  try {
    const id = localStorage.getItem(LAST);
    if (id && (await openProject(id, true)) === false) rememberLast(null);
  } catch (e) {
    console.error(e);
    rememberLast(null);
  }
}
