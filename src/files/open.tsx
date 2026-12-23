// Abrir archivos: como proyecto nuevo o como capa del que está abierto.
import { docFromImage, editor, MAX_AREA, MAX_SIDE } from '@/core/editor';
import { uiActions } from '@/core/store';
import type { Doc } from '@/core/types';
import { createCanvas, ctx2d, loadImage, uid } from '@/core/util';
import { UserFacingError, userMessage } from '@/lib/ai/errors';
import { services } from '@/services';
import { closeProject, openDoc, openProject } from './autosave';
import { toJson } from './project';
import { sniff, type FileKind } from './sniff';

const baseName = (n: string) => n.replace(/\.[^.]+$/, '') || 'Imagen';

const HEIC =
  'Este navegador no puede abrir fotos HEIC. Convertila a JPG, o en el iPhone elegí Ajustes → Cámara → Formatos → Más compatible.';
const UNKNOWN =
  'Ese tipo de archivo no se puede abrir. Probá con JPG, PNG, WebP, PSD o un proyecto de Lumista.';

const kindOf = async (f: Blob, name: string): Promise<FileKind> =>
  sniff(new Uint8Array(await f.slice(0, 256).arrayBuffer()), name, f.type);

/** Lee una imagen respetando la orientación de la cámara. */
export async function readImage(file: Blob, kind?: FileKind): Promise<HTMLCanvasElement> {
  const k = kind ?? (await kindOf(file, ''));
  // El navegador solo reconoce un SVG por su tipo, no por el contenido.
  const url = URL.createObjectURL(k === 'svg' ? new Blob([file], { type: 'image/svg+xml' }) : file);
  try {
    const img = await loadImage(url).catch(() => {
      throw new UserFacingError(
        k === 'heic'
          ? HEIC
          : k === 'other'
            ? UNKNOWN
            : 'No se pudo abrir esa imagen: puede estar dañada. Probá con JPG, PNG o WebP.',
      );
    });
    // Un SVG sin medidas puede venir con tamaño 0.
    const w = img.naturalWidth || 1024;
    const h = img.naturalHeight || 1024;
    const s = Math.min(1, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_AREA / (w * h)));
    const c = createCanvas(w * s, h * s);
    const g = ctx2d(c, true);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    if (s < 1) uiActions.toast(`La imagen era muy grande: se abrió a ${c.width} × ${c.height}`);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Abre un proyecto recibido. Si ya hay uno con el mismo id, no lo pisa. */
async function openArchived(doc: Doc): Promise<boolean> {
  if (!(await closeProject())) return false;
  const old = await services.projects.load(doc.id).catch(() => null);
  if (!old) return openDoc(doc);
  // Es el mismo que ya está guardado: se sigue con ese en vez de duplicarlo.
  if (old.json === toJson(doc)) return (await openProject(doc.id)) === true;
  return openDoc({ ...doc, id: uid('d') });
}

function showWarnings(list: readonly string[]): void {
  if (!list.length) return;
  uiActions.dialog(
    'Se abrió con algunos cambios',
    <ul className="m-0 grid gap-2 pl-5 text-[14px]" data-warnings>
      {list.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>,
    [{ label: 'Entendido', primary: true, onClick: (close) => close() }],
  );
}

/**
 * Abre archivos. Sin documento (o con `asNew`), la primera imagen crea un proyecto y las demás entran como capas.
 * Un PSD o un proyecto de Lumista siempre se abre como proyecto nuevo.
 */
export async function openFiles(files: readonly File[], asNew = !editor.hasDoc): Promise<void> {
  if (!files.length) return;
  const busy = uiActions.busy(files.length > 1 ? 'Abriendo archivos…' : 'Abriendo…');
  const warnings: string[] = [];
  let fresh = asNew;
  try {
    for (const [i, f] of files.entries()) {
      const step = (p: number) => busy.update((i + p) / files.length);
      step(0);
      const kind = await kindOf(f, f.name);
      const name = baseName(f.name);
      try {
        if (kind === 'psd') {
          busy.update(null, 'Abriendo el PSD…');
          const { readPsd } = await import('./psd');
          const r = await readPsd(await f.arrayBuffer(), name, step);
          if (!(await openDoc(r.doc))) return;
          warnings.push(...r.warnings);
          fresh = false;
        } else if (kind === 'lumista') {
          busy.update(null, 'Abriendo el proyecto…');
          const { readArchive } = await import('./archive');
          if (!(await openArchived(await readArchive(await f.arrayBuffer())))) return;
          fresh = false;
        } else {
          const c = await readImage(f, kind);
          if (fresh || !editor.hasDoc) {
            if (!(await openDoc(docFromImage(name, c, c.width, c.height)))) return;
            fresh = false;
          } else editor.placeImage(c, name);
        }
      } catch (e) {
        // Uno que no se puede abrir no frena a los demás.
        console.warn(e);
        const text = userMessage(e, 'No se pudo abrir ese archivo');
        uiActions.toast(files.length > 1 ? `${f.name}: ${text}` : text, 'err');
      }
    }
  } finally {
    busy.done();
  }
  showWarnings(warnings);
}

const PROJECT_EXT = '.psd,.psb,.lumista';
/**
 * Filtro del selector. En Android, un filtro con extensiones que el sistema no conoce deja los PSD y los
 * proyectos en gris, así que "archivo" va sin filtro; "foto" abre la galería.
 */
function acceptFor(kind: 'photo' | 'any'): string {
  if (kind === 'any') return '';
  return matchMedia('(pointer: coarse)').matches ? 'image/*' : `image/*,${PROJECT_EXT}`;
}

/** Selector de archivos del sistema. `kind`: "photo" para elegir imágenes, "any" también PSD y proyectos. */
export function chooseFiles(
  opts: { asNew?: boolean; multiple?: boolean; kind?: 'photo' | 'any' } = {},
): void {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = acceptFor(opts.kind ?? (opts.asNew === false ? 'photo' : 'any'));
  i.multiple = opts.multiple ?? false;
  i.hidden = true;
  // En el documento: algunos celulares ignoran un selector que no está en la página.
  document.body.append(i);
  i.onchange = () => {
    void openFiles([...(i.files ?? [])], opts.asNew);
    i.remove();
  };
  i.oncancel = () => i.remove();
  i.click();
}
