// Un filtro a medio aplicar: vista previa sobre la capa, y al final un solo paso en el historial.
import { create } from 'zustand';
import {
  filterIsNeutral,
  filterMargin,
  runFilter,
  type FilterKind,
  type FilterParams,
} from '@/core/adjust/filters';
import { editor, onSettle, onUndoPending, useEditor } from '@/core/editor';
import { paintTarget, PixelEdit, type Target } from '@/core/pixel-edit';
import { inflate, intersect, isEmpty, rect, roundOut } from '@/core/rect';
import { uiActions } from '@/core/store';
import * as tree from '@/core/tree';
import type { LayerMask, RasterLayer, Rect } from '@/core/types';
import { createCanvas, ctx2d, debounce } from '@/core/util';
import { useView, view } from '@/core/view';
import { userMessage } from '@/lib/ai/errors';
import { useTools } from '@/tools/state';
import type { FilterDone, FilterJob } from '@/workers/filter.worker';
import { FILTERS } from './filter-meta';

interface FilterState {
  params: FilterParams | null;
  computing: boolean;
  /** true si la foto es grande y se muestra una aproximación hasta aplicar. */
  rough: boolean;
}
export const useFilter = create<FilterState>(() => ({ params: null, computing: false, rough: false }));

/** Hasta este tamaño la vista previa es el resultado real de toda la zona. */
const FULL = { blur: 3e6, sharpen: 3e6, denoise: 1.2e6, grain: 4e6, pixelate: 4e6 } as const;
const BAND = 1.5e6;
const area = (r: Rect): number => r.w * r.h;

// ---------- worker ----------

let worker: Worker | null | undefined;
let seq = 0;
let waiting: { id: number; ok: (d: Uint8ClampedArray<ArrayBuffer>) => void; no: (e: Error) => void } | null =
  null;

function stopWorker(): void {
  worker?.terminate();
  worker = undefined;
  waiting?.no(new Error('cancelado'));
  waiting = null;
}

function compute(job: Omit<FilterJob, 'id'>): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const here = () => runFilter(job.data, job.w, job.h, job.params, job.at);
  if (worker === undefined)
    try {
      worker = new Worker(new URL('../../workers/filter.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
  const w = worker;
  if (!w) return Promise.resolve().then(here);
  return new Promise((ok, no) => {
    const id = ++seq;
    waiting = { id, ok, no };
    w.onmessage = (e: MessageEvent<FilterDone>) => {
      if (waiting?.id !== e.data.id) return;
      waiting = null;
      ok(e.data.data);
    };
    w.onerror = (e) => {
      // Sin workers en este navegador: se calcula acá, aunque trabe un momento.
      e.preventDefault();
      w.terminate();
      worker = null;
      waiting = null;
      try {
        ok(here());
      } catch (err) {
        no(err instanceof Error ? err : new Error(String(err)));
      }
    };
    w.postMessage({ ...job, id } satisfies FilterJob);
  });
}

// ---------- sesión ----------

class Session {
  private edit: PixelEdit;
  private stop: (() => void)[] = [];
  private closed = false;
  private running = false;
  private again = false;
  private applying = false;
  /** Zona que ahora muestra el resultado en vez del original. */
  private shown: { zone: Rect; content: HTMLCanvasElement | null } | null = null;
  /** Valores para los que lo que se ve ya es el resultado final. */
  private exact: FilterParams | null = null;
  private changed = false;
  private backTo: string;

  constructor(target: Target) {
    this.edit = new PixelEdit(target);
    // Con la mano se puede recorrer la foto; otra herramienta cierra el filtro antes de tocar píxeles.
    this.backTo = useTools.getState().tool;
    useTools.setState({ tool: 'hand' });
    const later = debounce(() => void this.preview(), 200);
    this.stop.push(
      onSettle(() => this.settle()),
      onUndoPending(() => {
        if (this.applying) return true;
        this.cancel();
        return true;
      }),
      useView.subscribe(() => {
        if (!this.applying && useFilter.getState().rough) later();
      }),
      useEditor.subscribe((s, p) => {
        if (s.sel !== p.sel && !this.applying) {
          this.exact = null;
          later();
        }
      }),
      () => later.cancel(),
    );
  }

  private get params(): FilterParams {
    return useFilter.getState().params!;
  }

  private part(): RasterLayer | LayerMask {
    const l = tree.find(editor.doc.layers, this.edit.layerId)!;
    return this.edit.isMask ? l.mask! : (l as RasterLayer);
  }

  /** Zona del documento que cambia con estos valores. */
  private zone(p: FilterParams): Rect {
    const b = this.part();
    let r = editor.docRect;
    if (!this.edit.isMask) {
      const own = rect(b.x, b.y, b.bmp.w, b.bmp.h);
      // El desenfoque se derrama fuera de los bordes de la capa.
      r = intersect(r, p.kind === 'blur' ? inflate(own, filterMargin(p)) : own);
    }
    const { sel } = editor.state;
    return sel ? intersect(r, sel.bounds) : r;
  }

  /** Original de una zona, a la escala pedida, sin lo que ya se cambió. */
  private source(r: Rect, w: number, h: number): CanvasRenderingContext2D {
    const g = ctx2d(createCanvas(w, h), true);
    const s = w / r.w;
    g.setTransform(s, 0, 0, h / r.h, 0, 0);
    g.translate(-r.x, -r.y);
    g.imageSmoothingEnabled = s !== 1;
    const p = this.part();
    if (this.edit.isMask && (p as LayerMask).outside) {
      g.fillStyle = '#fff';
      g.fillRect(r.x, r.y, r.w, r.h);
      g.clearRect(p.x, p.y, p.bmp.w, p.bmp.h);
    }
    g.drawImage(p.bmp.forScale(s), p.x, p.y, p.bmp.w, p.bmp.h);
    const i = this.shown && intersect(this.shown.zone, r);
    if (i && !isEmpty(i)) {
      g.clearRect(i.x, i.y, i.w, i.h);
      g.drawImage(this.edit.before(i), i.x, i.y);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    return g;
  }

  /** Resultado para una zona, del tamaño de la zona. */
  private async compute(zone: Rect, p: FilterParams, scale: number): Promise<HTMLCanvasElement> {
    const r = intersect(inflate(zone, filterMargin(p)), editor.docRect);
    const w = Math.max(1, Math.round(r.w * scale));
    const h = Math.max(1, Math.round(r.h * scale));
    const g = this.source(r, w, h);
    const { data } = g.getImageData(0, 0, w, h);
    const out = await compute({ data, w, h, params: p, at: { x: r.x * scale, y: r.y * scale, scale } });
    g.putImageData(new ImageData(out, w, h), 0, 0);
    if (scale === 1 && r.w === zone.w && r.h === zone.h) return g.canvas;
    const c = createCanvas(zone.w, zone.h);
    const kx = w / r.w;
    const ky = h / r.h;
    ctx2d(c, true).drawImage(
      g.canvas,
      (zone.x - r.x) * kx,
      (zone.y - r.y) * ky,
      zone.w * kx,
      zone.h * ky,
      0,
      0,
      zone.w,
      zone.h,
    );
    return c;
  }

  private restore(): void {
    if (!this.shown?.content) {
      this.shown = null;
      return;
    }
    const { zone } = this.shown;
    this.edit.restore(zone);
    this.edit.changed(zone);
    this.shown = null;
  }

  private show(zone: Rect, content: HTMLCanvasElement): void {
    this.restore();
    this.edit.put(zone, content);
    this.shown = { zone, content };
    this.changed = true;
  }

  /** Recalcula lo que se ve. Si ya está calculando, repite al terminar con los últimos valores. */
  async preview(): Promise<void> {
    if (this.closed || this.applying) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    useFilter.setState({ computing: true });
    try {
      do {
        this.again = false;
        const p = this.params;
        const all = this.zone(p);
        let zone = all;
        let scale = 1;
        const whole = area(all) <= FULL[p.kind];
        if (!whole) {
          const { vw, vh } = view.state;
          const [x0, y0] = view.toDoc(0, 0);
          const [x1, y1] = view.toDoc(vw, vh);
          zone = intersect(all, roundOut(rect(x0, y0, x1 - x0, y1 - y0)));
          scale = Math.min(1, Math.sqrt(FULL[p.kind] / Math.max(1, area(zone))));
        }
        useFilter.setState({ rough: !whole });
        this.exact = null;
        if (isEmpty(zone) || filterIsNeutral(p)) this.restore();
        else {
          const c = await this.compute(zone, p, scale);
          if (this.closed || this.applying) return;
          this.show(zone, c);
          if (whole) this.exact = p;
        }
      } while (this.again);
    } catch (e) {
      if (!this.closed && !this.applying) this.fail(e);
    } finally {
      this.running = false;
      if (!this.closed) useFilter.setState({ computing: false });
    }
  }

  /** Mostrar el original mientras se mantiene apretado. */
  compare(on: boolean): void {
    const s = this.shown;
    if (!s?.content || this.applying) return;
    this.edit.restore(s.zone);
    if (on) this.edit.changed(s.zone);
    else this.edit.put(s.zone, s.content);
  }

  async apply(): Promise<void> {
    if (this.applying || this.closed) return;
    const p = this.params;
    if (filterIsNeutral(p)) return this.cancel();
    if (this.exact === p) return this.finish(true);
    this.applying = true;
    if (this.running) stopWorker();
    const { name, action } = FILTERS[p.kind];
    const busy = uiActions.busy(`${action}…`);
    try {
      this.restore();
      const all = this.zone(p);
      if (isEmpty(all)) {
        this.applying = false;
        uiActions.toast('Lo seleccionado queda fuera de la capa', 'err');
        return;
      }
      this.edit.touch(all);
      const step = Math.ceil(Math.max(64, BAND / all.w, filterMargin(p) * 2));
      this.changed = true;
      for (let y = all.y; y < all.y + all.h; y += step) {
        const band = rect(all.x, y, all.w, Math.min(step, all.y + all.h - y));
        const c = await this.compute(band, p, 1);
        if (this.closed) return;
        this.edit.put(band, c);
        this.shown = { zone: rect(all.x, all.y, all.w, y + band.h - all.y), content: null };
        busy.update((y + band.h - all.y) / all.h);
      }
      this.finish(true);
      uiActions.toast(`${name}: listo`, 'ok');
    } catch (e) {
      this.applying = false;
      if (!this.closed) this.fail(e);
    } finally {
      busy.done();
    }
  }

  private fail(e: unknown): void {
    console.error(e);
    this.finish(false);
    uiActions.toast(userMessage(e, 'No se pudo aplicar el filtro. Probá con una zona más chica.'), 'err');
  }

  cancel(): void {
    this.finish(false);
  }

  /** Empieza otra acción: si lo que se ve es el resultado final, queda; si no, se descarta y se avisa. */
  private settle(): void {
    if (this.closed) return;
    if (this.exact && this.exact === this.params) return this.finish(true);
    const lost = !filterIsNeutral(this.params);
    this.finish(false);
    if (lost) uiActions.toast('El filtro se descartó porque no llegó a aplicarse');
  }

  private finish(keep: boolean): void {
    if (this.closed) return;
    this.closed = true;
    for (const f of this.stop) f();
    if (this.running || this.applying) stopWorker();
    const p = this.params;
    if (keep) this.edit.commit(FILTERS[p.kind].name);
    else if (this.changed) {
      this.edit.cancel();
      // El autoguardado pudo haber tomado la vista previa: que vuelva a guardar.
      useEditor.setState((s) => ({ rev: s.rev + 1 }));
    }
    session = null;
    useFilter.setState({ params: null, computing: false, rough: false });
    if (useTools.getState().tool === 'hand') useTools.setState({ tool: this.backTo });
  }
}

let session: Session | null = null;
/** Últimos valores usados de cada filtro. */
const last = new Map<FilterKind, FilterParams>();

export function openFilter(kind: FilterKind): void {
  editor.settle();
  const mask = editor.state.editMask;
  if (mask && kind !== 'blur' && kind !== 'pixelate')
    return void uiActions.toast('Ese filtro no sirve en una máscara: elegí la imagen de la capa', 'err');
  const target = paintTarget({ allowMask: mask });
  if (!target) return;
  const { layer } = target;
  const { sel } = editor.state;
  if (!target.isMask && layer.type === 'raster') {
    const own = intersect(rect(layer.x, layer.y, layer.bmp.w, layer.bmp.h), editor.docRect);
    if (layer.bmp.w * layer.bmp.h === 1 || isEmpty(own))
      return void uiActions.toast('La capa está vacía: elegí una con contenido', 'err');
    if (sel && isEmpty(intersect(own, sel.bounds)))
      return void uiActions.toast('Lo seleccionado queda fuera de la capa', 'err');
  }
  useFilter.setState({ params: last.get(kind) ?? FILTERS[kind].initial, computing: false, rough: false });
  session = new Session(target);
  void session.preview();
}

export function setFilter(p: FilterParams): void {
  if (!session) return;
  last.set(p.kind, p);
  useFilter.setState({ params: p });
  void session.preview();
}
export const applyFilter = (): void => void session?.apply();
export const cancelFilter = (): void => session?.cancel();
export const compareFilter = (on: boolean): void => session?.compare(on);
