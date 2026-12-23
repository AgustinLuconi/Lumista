// Proyectos guardados en el navegador con IndexedDB. Todo un guardado va en una sola transacción:
// si el navegador se cierra en el medio, queda la versión anterior completa.
import type { ProjectStore, ProjectSummary, StoredProject } from '../types';

const DB = 'lumista';
type Row = ProjectSummary & { json: string; keys: string[] };

let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('sin IndexedDB'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('projects', { keyPath: 'id' });
      r.result.createObjectStore('images');
    };
    r.onsuccess = () => {
      // Si otra pestaña actualiza o borra la base, se suelta la conexión.
      r.result.onversionchange = () => {
        r.result.close();
        db = null;
      };
      resolve(r.result);
    };
    r.onerror = () => reject(r.error ?? new Error('IndexedDB'));
  });
  db.catch(() => (db = null));
  return db;
}

const wait = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB'));
  });
const done = (t: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = t.onabort = () => reject(t.error ?? new Error('IndexedDB'));
  });
const imageKey = (id: string, k: string) => `${id}/${k}`;

export class IndexedDBProjectStore implements ProjectStore {
  async list(): Promise<ProjectSummary[]> {
    const t = (await open()).transaction('projects');
    const rows = await wait(t.objectStore('projects').getAll() as IDBRequest<Row[]>);
    return rows
      .map(({ id, name, updatedAt, width, height, thumb }) => ({ id, name, updatedAt, width, height, thumb }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async load(id: string): Promise<StoredProject | null> {
    const t = (await open()).transaction(['projects', 'images']);
    const row = await wait(t.objectStore('projects').get(id) as IDBRequest<Row | undefined>);
    if (!row) return null;
    const s = t.objectStore('images');
    const blobs = await Promise.all(
      row.keys.map((k) => wait(s.get(imageKey(id, k)) as IDBRequest<Blob | undefined>)),
    );
    const images = new Map<string, Blob>();
    row.keys.forEach((k, i) => {
      const b = blobs[i];
      if (b) images.set(k, b);
    });
    const { keys: _, ...rest } = row;
    return { ...rest, images };
  }

  async save(p: StoredProject, keep: ReadonlySet<string>): Promise<void> {
    const t = (await open()).transaction(['projects', 'images'], 'readwrite');
    const end = done(t);
    const rows = t.objectStore('projects');
    const imgs = t.objectStore('images');
    const old = await wait(rows.get(p.id) as IDBRequest<Row | undefined>);
    const { images, ...rest } = p;
    for (const [k, b] of images) imgs.put(b, imageKey(p.id, k));
    const keys = [...new Set([...keep, ...images.keys()])];
    const now = new Set(keys);
    for (const k of old?.keys ?? []) if (!now.has(k)) imgs.delete(imageKey(p.id, k));
    rows.put({ ...rest, keys } satisfies Row);
    await end;
  }

  async remove(id: string): Promise<void> {
    const t = (await open()).transaction(['projects', 'images'], 'readwrite');
    const end = done(t);
    t.objectStore('projects').delete(id);
    t.objectStore('images').delete(IDBKeyRange.bound(`${id}/`, `${id}/\uffff`));
    await end;
  }
}
