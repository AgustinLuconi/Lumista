import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { editor, MAX_SIDE } from '@/core/editor';
import { uiActions } from '@/core/store';
import type { Doc } from '@/core/types';
import { canvasToBlob, nextFrame, safeFilename } from '@/core/util';
import {
  canWebp,
  estimate,
  exportImage,
  exportSize,
  formatBytes,
  hasAlpha,
  isImage,
  MIME,
  renderAt,
  takeSample,
  type ExportFormat,
  type Sample,
  type SizeId,
} from '@/files/export';
import { saveFile } from '@/files/save';
import { userMessage } from '@/lib/ai/errors';
import { cx } from '@/ui/cx';
import { Button, ColorField, DialogFooter, Slider } from '@/ui/kit';
import { NumberField } from './NumberField';

interface Prefs {
  format: ExportFormat;
  quality: number;
  size: SizeId;
  bg: string;
}
const KEY = 'lumista-exportar';
const FORMATS: readonly (readonly [ExportFormat, string, string])[] = [
  ['jpg', 'JPG', 'Liviano, ideal para fotos y redes.'],
  ['png', 'PNG', 'Sin pérdida y con transparencia.'],
  ['webp', 'WebP', 'Más liviano que JPG, con transparencia. Para la web.'],
  ['psd', 'PSD', 'Con todas las capas, para seguir en Photoshop o Photopea.'],
  ['lumista', 'Proyecto', 'Todo el trabajo en un archivo, para seguir en Lumista en otro equipo.'],
];
const SIZES: readonly (readonly [SizeId, string])[] = [
  ['100', 'Original'],
  ['50', '50 %'],
  ['2048', '2048 px'],
  ['1080', '1080 px'],
  ['custom', 'Otro'],
];

function readPrefs(): Prefs {
  const base: Prefs = { format: 'jpg', quality: 90, size: '100', bg: '#ffffff' };
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    if (FORMATS.some(([f]) => f === p.format) && (p.format !== 'webp' || canWebp())) base.format = p.format!;
    if (typeof p.quality === 'number' && p.quality >= 10 && p.quality <= 100) base.quality = p.quality;
    // "Otro" depende de cada imagen: no se recuerda.
    if (p.size !== 'custom' && SIZES.some(([s]) => s === p.size)) base.size = p.size!;
    if (/^#[0-9a-f]{6}$/i.test(p.bg ?? '')) base.bg = p.bg!;
  } catch {
    // Sin preferencias guardadas.
  }
  return base;
}
function writePrefs(p: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Sin almacenamiento: la próxima vez arranca con lo de siempre.
  }
}

/** Opciones con blancos cómodos para el dedo. */
function Options<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string, ...string[]])[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-xs text-muted">{label}</span>
      <div role="group" aria-label={label} className="flex gap-1.5">
        {options.map(([v, t]) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className="h-11 flex-auto rounded-lg border border-line bg-panel2 px-1.5 text-[12.5px] font-semibold whitespace-nowrap aria-pressed:border-accent aria-pressed:bg-accent-soft"
          >
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

const PREVIEW = 420;

interface Preview {
  url: string | null;
  bytes: number | null;
  alpha: boolean;
}

/** Vista previa y peso estimado: se recalculan un momento después del último cambio. */
function usePreview(doc: Doc, p: Prefs, w: number, h: number): Preview {
  const [state, setState] = useState<Preview>({ url: null, bytes: null, alpha: false });
  const cache = useRef<{ key: string; sample: Sample; small: HTMLCanvasElement; alpha: boolean } | null>(
    null,
  );
  const url = useRef<string | null>(null);
  const { format, quality, bg } = p;
  useEffect(() => {
    let off = false;
    const run = async () => {
      const f = isImage(format) ? format : 'png';
      const fill = format === 'jpg' ? bg : null;
      const key = `${w}x${h}${fill}`;
      if (cache.current?.key !== key) {
        const s = Math.min(1, PREVIEW / Math.max(w, h));
        const pw = Math.max(1, Math.round(w * s));
        const ph = Math.max(1, Math.round(h * s));
        const bare = renderAt(doc, pw, ph, null);
        const alpha = hasAlpha(bare);
        const small = fill && alpha ? renderAt(doc, pw, ph, fill) : bare;
        cache.current = { key, sample: takeSample(doc, w, h, fill), small, alpha };
      }
      const { sample, small, alpha } = cache.current;
      const [blob, bytes] = await Promise.all([
        canvasToBlob(small, MIME[f], quality / 100),
        isImage(format) ? estimate(sample, format, quality) : null,
      ]);
      if (off) return;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      setState({ url: url.current, bytes, alpha });
    };
    const t = setTimeout(() => void run().catch((e: unknown) => console.error(e)), cache.current ? 180 : 30);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [doc, format, quality, bg, w, h]);
  useEffect(
    () => () => {
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = null;
      const c = cache.current;
      cache.current = null;
      if (c) c.sample.canvas.width = c.small.width = 0;
    },
    [],
  );
  return state;
}

const shareable = (f: File): boolean => {
  try {
    return !!navigator.canShare?.({ files: [f] });
  } catch {
    return false;
  }
};

const canCopy = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;

async function share(file: File): Promise<void> {
  try {
    await navigator.share({ files: [file] });
  } catch (e) {
    const { name } = e as Error;
    if (name === 'AbortError') return;
    if (name !== 'NotAllowedError') {
      console.error(e);
      uiActions.toast('No se pudo compartir. Probá con Descargar.', 'err');
      return;
    }
    // Preparar una foto grande tarda más de lo que el celular espera después del toque: se pide otro.
    uiActions.dialog('Lista para compartir', `${file.name} · ${formatBytes(file.size)}`, [
      { label: 'Cancelar', onClick: (c) => c() },
      {
        label: 'Compartir',
        primary: true,
        onClick: (c) => {
          c();
          navigator.share({ files: [file] }).catch((err: Error) => {
            if (err.name !== 'AbortError')
              uiActions.toast('No se pudo compartir. Probá con Descargar.', 'err');
          });
        },
      },
    ]);
  }
}

function Export({ doc, close }: { doc: Doc; close: () => void }) {
  const [p, setPrefs] = useState(readPrefs);
  const [name, setName] = useState(doc.name);
  const [custom, setCustom] = useState(doc.width);
  const set = (patch: Partial<Prefs>) => {
    const next = { ...p, ...patch };
    setPrefs(next);
    writePrefs(next);
  };
  const image = isImage(p.format);
  const [w, h] = image ? exportSize(doc.width, doc.height, p.size, custom) : [doc.width, doc.height];
  const preview = usePreview(doc, p, w, h);
  const canShare = useMemo(() => shareable(new File(['x'], 'x.jpg', { type: 'image/jpeg' })), []);
  const formats = useMemo(() => FORMATS.filter(([f]) => f !== 'webp' || canWebp()), []);
  const hint = FORMATS.find(([f]) => f === p.format)?.[2];

  /** Arma el archivo con una espera a la vista. */
  const build = async (): Promise<File | null> => {
    close();
    const busy = uiActions.busy('Exportando…');
    try {
      // Dos cuadros: que la espera se vea antes de ocupar el hilo.
      await nextFrame();
      await nextFrame();
      let blob: Blob;
      if (isImage(p.format))
        blob = await exportImage(doc, { format: p.format, quality: p.quality, w, h, bg: p.bg });
      else if (p.format === 'psd') {
        const r = await (await import('@/files/psd')).writePsd(doc);
        blob = r.blob;
        for (const t of r.warnings) uiActions.toast(t);
      } else blob = await (await import('@/files/archive')).writeArchive(doc, (f) => busy.update(f));
      return new File([blob], `${safeFilename(name, 'lumista')}.${p.format}`, { type: blob.type });
    } catch (e) {
      console.error(e);
      uiActions.toast(
        userMessage(e, 'No se pudo exportar. Si la imagen es muy grande, probá con un tamaño menor.'),
        'err',
      );
      return null;
    } finally {
      busy.done();
    }
  };
  const download = async () => {
    const f = await build();
    if (f && (await saveFile(f, f.name))) uiActions.toast(`${f.name} · ${formatBytes(f.size)}`, 'ok');
  };
  const send = async () => {
    const f = await build();
    if (!f) return;
    if (shareable(f)) await share(f);
    else {
      uiActions.toast('Este tipo de archivo no se puede compartir desde acá: se descargó.');
      await saveFile(f, f.name);
    }
  };
  const copy = async () => {
    close();
    const busy = uiActions.busy('Copiando…');
    try {
      // La promesa va adentro: Safari exige pedir el portapapeles en el mismo toque.
      const png = exportImage(doc, { format: 'png', quality: 100, w, h, bg: p.bg });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      uiActions.toast('Imagen copiada', 'ok');
    } catch (e) {
      console.error(e);
      uiActions.toast('No se pudo copiar la imagen en este navegador', 'err');
    } finally {
      busy.done();
    }
  };

  return (
    // Las opciones se deslizan y los botones quedan siempre a la vista, también en pantallas bajas.
    <div className="flex max-h-[calc(100dvh-128px)] flex-col" data-export>
      <div className="-mx-4.5 grid min-h-0 gap-4 overflow-y-auto px-4.5 pb-1">
        <div className="flex items-center gap-3">
          <div className="checker grid size-28 flex-none phone:landscape:size-16 place-items-center overflow-hidden rounded-lg border border-line">
            {preview.url && (
              <img src={preview.url} alt="Vista previa" className="max-h-full max-w-full object-contain" />
            )}
          </div>
          <div className="grid min-w-0 gap-1">
            <b className="text-[17px] tabular-nums" data-size>
              {w} × {h}
            </b>
            {image && (
              <span className="text-[14px] tabular-nums" data-bytes={preview.bytes ?? undefined}>
                {preview.bytes === null ? 'Calculando el peso…' : `Pesa unos ${formatBytes(preview.bytes)}`}
              </span>
            )}
            <span className="text-[12.5px] leading-snug text-muted">{hint}</span>
          </div>
        </div>
        <Options label="Formato" options={formats} value={p.format} onChange={(format) => set({ format })} />
        {image && (
          <>
            {p.format !== 'png' && (
              <Slider
                label="Calidad"
                min={10}
                max={100}
                value={p.quality}
                format={(v) => `${v} %`}
                onChange={(quality) => set({ quality })}
              />
            )}
            <Options label="Tamaño" options={SIZES} value={p.size} onChange={(size) => set({ size })} />
            {p.size === 'custom' && (
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Ancho en píxeles"
                  value={w}
                  onChange={(v) => setCustom(Math.min(MAX_SIDE, v))}
                />
                <NumberField
                  label="Alto en píxeles"
                  value={h}
                  onChange={(v) => setCustom((Math.min(MAX_SIDE, v) * doc.width) / doc.height)}
                />
              </div>
            )}
            {p.format === 'jpg' && preview.alpha && (
              <ColorField
                label="Color de fondo (el JPG no tiene transparencia)"
                value={p.bg}
                onChange={(bg) => set({ bg })}
              />
            )}
          </>
        )}
        <label className="grid gap-1.5">
          <span className="text-xs text-muted">Nombre del archivo</span>
          <span className="flex items-center rounded-lg border border-line bg-panel2 focus-within:border-accent">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              className="h-11 min-w-0 flex-1 rounded-lg bg-transparent px-3 text-base outline-none"
            />
            <span className="pr-3 text-muted">.{p.format}</span>
          </span>
        </label>
      </div>
      <DialogFooter>
        {image && canCopy() && (
          <Foot icon="copy" onClick={() => void copy()}>
            Copiar imagen
          </Foot>
        )}
        {canShare && (
          <Foot icon="share" onClick={() => void send()}>
            Compartir
          </Foot>
        )}
        <Foot icon="download" primary onClick={() => void download()}>
          Descargar
        </Foot>
      </DialogFooter>
    </div>
  );
}

/** En el celular, Copiar y Compartir van lado a lado y Descargar ocupa todo el ancho. */
const Foot = ({
  icon,
  primary,
  onClick,
  children,
}: {
  icon: 'copy' | 'share' | 'download';
  primary?: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <Button
    icon={icon}
    primary={primary}
    onClick={onClick}
    className={cx('h-11 phone:flex-1', primary && 'phone:basis-full phone:landscape:basis-0')}
  >
    {children}
  </Button>
);

export function openExport(): void {
  editor.settle();
  let close = () => {};
  close = uiActions.dialog('Exportar', <Export doc={editor.doc} close={() => close()} />);
}
