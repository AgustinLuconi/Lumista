// Editor: el documento abierto, el historial y las operaciones sobre capas. No sabe nada de React ni de la pantalla.
import { create } from 'zustand';
import type { Adjustment } from './adjust/types';
import { Bitmap } from './bitmap';
import { layerBounds, renderRegion } from './compose';
import { History } from './history';
import { intersect, isEmpty, rect, union } from './rect';
import { selectAll, selectionCanvas, type Selection } from './selection';
import { uiActions } from './store';
import { loadFont, renderText } from './text';
import * as tree from './tree';
import type {
  AdjustLayer,
  Doc,
  GroupLayer,
  Layer,
  LayerMask,
  Matrix,
  RasterLayer,
  Rect,
  TextLayer,
  TextProps,
} from './types';
import { createCanvas, ctx2d, uid } from './util';

/** Lo que se guarda en cada paso de deshacer. */
export interface Snapshot {
  doc: Doc;
  sel: Selection | null;
  activeId: string | null;
  /** true: se pinta en la máscara de la capa activa; false: en la capa. */
  editMask: boolean;
}

export interface EditorState {
  doc: Doc | null;
  sel: Selection | null;
  activeId: string | null;
  editMask: boolean;
  /** Aumenta con cada cambio del documento, también de píxeles. */
  rev: number;
  /** Aumenta al copiar: con más de 0 hay algo para pegar. */
  clip: number;
  canUndo: boolean;
  canRedo: boolean;
  /** Posición provisoria mientras se mueve o escala. */
  preview: ReadonlyMap<string, Matrix> | null;
  /** Capas ocultas por la herramienta en uso (texto que se está escribiendo). */
  skip: ReadonlySet<string> | null;
}

export const useEditor = create<EditorState>(() => ({
  doc: null,
  sel: null,
  activeId: null,
  editMask: false,
  rev: 0,
  clip: 0,
  canUndo: false,
  canRedo: false,
  preview: null,
  skip: null,
}));

const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
const history = new History<Snapshot>(mem <= 4 ? 250e6 : 600e6);

/** Lado máximo de un documento y superficie máxima (el celular se queda sin memoria antes que la compu). */
export const MAX_SIDE = 12000;
export const MAX_AREA = mem <= 4 ? 40e6 : 80e6;

type Damage = Rect | null;
const damageListeners = new Set<(r: Damage) => void>();
/** Avisa que hay que redibujar una zona del documento (null = todo). */
export function onDamage(fn: (r: Damage) => void): () => void {
  damageListeners.add(fn);
  return () => damageListeners.delete(fn);
}
export const damage = (r: Damage = null): void => damageListeners.forEach((f) => f(r));

/** Las herramientas con cambios sin confirmar (transformar, recortar, texto) los cierran antes de otra acción. */
const settlers = new Set<() => void>();
export function onSettle(fn: () => void): () => void {
  settlers.add(fn);
  return () => settlers.delete(fn);
}

const get = useEditor.getState;
const set = useEditor.setState;

export const newId = () => uid('c');
const base = (name: string) => ({
  id: newId(),
  name,
  visible: true,
  opacity: 1,
  blend: 'source-over' as const,
  locked: false,
  clip: false,
  mask: null,
});

export const makeRaster = (name: string, bmp: Bitmap, x = 0, y = 0): RasterLayer => ({
  ...base(name),
  type: 'raster',
  bmp,
  x,
  y,
});

const bitmapsOf = (doc: Doc): Set<Bitmap> => {
  const s = new Set<Bitmap>();
  for (const l of tree.walk(doc.layers)) {
    if (l.type === 'raster') s.add(l.bmp);
    if (l.mask) s.add(l.mask.bmp);
  }
  return s;
};

export const editor = {
  history,

  get doc(): Doc {
    const d = get().doc;
    if (!d) throw new Error('No hay documento abierto');
    return d;
  },
  get state(): EditorState {
    return get();
  },
  get hasDoc(): boolean {
    return get().doc !== null;
  },
  get docRect(): Rect {
    return rect(0, 0, this.doc.width, this.doc.height);
  },
  active(): Layer | null {
    const s = get();
    return s.doc ? tree.find(s.doc.layers, s.activeId) : null;
  },

  /** Cierra lo que haya a medio hacer en la herramienta actual. */
  settle(): void {
    for (const f of [...settlers]) f();
  },

  snapshot(): Snapshot {
    const { sel, activeId, editMask } = get();
    return { doc: this.doc, sel, activeId, editMask };
  },

  open(doc: Doc, opts: { activeId?: string | null } = {}): void {
    this.settle();
    history.clear();
    const top = doc.layers[doc.layers.length - 1];
    set((s) => ({
      doc,
      sel: null,
      activeId: opts.activeId && tree.find(doc.layers, opts.activeId) ? opts.activeId : (top?.id ?? null),
      editMask: false,
      rev: s.rev + 1,
      canUndo: false,
      canRedo: false,
      preview: null,
      skip: null,
    }));
    for (const l of tree.walk(doc.layers)) if (l.type === 'text') void this.ensureFont(l.id);
    damage();
  },

  close(): void {
    this.settle();
    history.clear();
    set({ doc: null, sel: null, activeId: null, preview: null, skip: null, canUndo: false, canRedo: false });
  },

  /**
   * Aplica un cambio y lo agrega al historial.
   * `key`: cambios seguidos con la misma clave (un deslizador) quedan en un solo paso.
   */
  commit(label: string, patch: Partial<Snapshot>, opts: { key?: string; before?: Snapshot } = {}): void {
    const before = opts.before ?? this.snapshot();
    const after = { ...this.snapshot(), ...patch };
    if (after.activeId && !tree.find(after.doc.layers, after.activeId))
      after.activeId = after.doc.layers[after.doc.layers.length - 1]?.id ?? null;
    const act = tree.find(after.doc.layers, after.activeId);
    if (after.editMask && !act?.mask) after.editMask = false;
    const last = history.last;
    if (opts.key && last && mergeKey === opts.key && !history.canRedo && !last.pixels) last.after = after;
    else {
      const old = bitmapsOf(before.doc);
      let bytes = after.sel !== before.sel ? (before.sel?.data.length ?? 0) : 0;
      if (after.doc !== before.doc) {
        const now = bitmapsOf(after.doc);
        for (const b of old) if (!now.has(b)) bytes += b.bytes;
        for (const b of now) if (!old.has(b)) bytes += b.bytes;
        for (const b of old) if (!now.has(b)) b.dropMips();
      }
      history.push({ label, before, after, bytes });
    }
    mergeKey = opts.key ?? null;
    this.apply(after);
  },

  /** Paso con píxeles pintados (lo usa PixelEdit). */
  commitPixels(label: string, pixels: { undo(): void; redo(): void }, bytes: number): void {
    const s = this.snapshot();
    history.push({ label, before: s, after: s, pixels, bytes });
    mergeKey = null;
    set((st) => ({ rev: st.rev + 1, canUndo: history.canUndo, canRedo: history.canRedo }));
  },

  /** Cambia el estado sin historial (vista previa de un deslizador, por ejemplo). */
  apply(s: Partial<Snapshot>, region: Damage = null): void {
    const docChanged = s.doc !== undefined && s.doc !== get().doc;
    set((st) => ({
      ...s,
      rev: st.rev + (docChanged ? 1 : 0),
      canUndo: history.canUndo,
      canRedo: history.canRedo,
    }));
    if (docChanged) damage(region);
  },

  undo(): void {
    if (cancelers.size) {
      // Con algo a medio hacer, deshacer lo descarta.
      const list = [...cancelers];
      let used = false;
      for (const f of list) used = f() || used;
      if (used) return;
    }
    const s = history.undo();
    mergeKey = null;
    if (s) {
      this.apply(s);
      damage();
    }
  },

  redo(): void {
    this.settle();
    const s = history.redo();
    mergeKey = null;
    if (s) {
      this.apply(s);
      damage();
    }
  },

  // ---------- capas ----------

  setActive(id: string | null, editMask = false): void {
    if (get().activeId === id && get().editMask === editMask) return;
    this.settle();
    const l = tree.find(this.doc.layers, id);
    set({ activeId: id, editMask: editMask && !!l?.mask });
  },

  /** Cambia propiedades de una capa. `key` junta los cambios seguidos de un deslizador en un paso. */
  updateLayer(id: string, patch: Partial<Layer>, label: string, key?: string): void {
    const doc = this.doc;
    const layers = tree.replace(doc.layers, id, (l) => ({ ...l, ...patch }) as Layer);
    this.commit(label, { doc: { ...doc, layers } }, key ? { key: `${id}:${key}` } : {});
  },

  /** Termina la serie de cambios de un deslizador: el próximo será otro paso. */
  endMerge(): void {
    mergeKey = null;
  },

  /** Dónde entra una capa nueva: arriba de la activa, en el mismo grupo. */
  insertionPoint(): { parent: string | null; index: number } {
    const { activeId } = get();
    const doc = this.doc;
    const act = tree.find(doc.layers, activeId);
    if (act?.type === 'group' && act.open) return { parent: act.id, index: act.children.length };
    const at = activeId ? tree.locate(doc.layers, activeId) : null;
    if (!at) return { parent: null, index: doc.layers.length };
    // No separa una base de las capas recortadas a ella.
    const sib = tree.childrenOf(doc.layers, at.parent);
    let index = at.index + 1;
    while (sib[index]?.clip) index++;
    return { parent: at.parent, index };
  },

  addLayers(items: readonly Layer[], label: string, patch: Partial<Snapshot> = {}): void {
    this.settle();
    const { parent, index } = this.insertionPoint();
    const doc = patch.doc ?? this.doc;
    this.commit(label, {
      ...patch,
      doc: { ...doc, layers: tree.insert(doc.layers, items, parent, index) },
      activeId: items[items.length - 1]?.id ?? get().activeId,
      editMask: false,
    });
  },

  addEmpty(): void {
    this.addLayers([makeRaster(tree.nextName(this.doc.layers, 'Capa'), new Bitmap([1, 1]))], 'Capa nueva');
  },

  /** Capa de ajuste. Si hay algo seleccionado, el ajuste afecta solo esa zona (queda como máscara). */
  addAdjustment(adj: Adjustment, name: string): string {
    this.settle();
    const sel = get().sel;
    const l: AdjustLayer = {
      ...base(tree.nextName(this.doc.layers, name)),
      type: 'adjust',
      adj,
      mask: sel ? maskFromSelection(sel) : null,
    };
    this.addLayers([l], name, { sel: null });
    return l.id;
  },

  addText(text: TextProps, cx: number, cy: number): string {
    const l: TextLayer = { ...base(textName(text.text)), type: 'text', text, cx, cy, angle: 0 };
    this.addLayers([l], 'Texto');
    void this.ensureFont(l.id);
    return l.id;
  },

  setText(id: string, text: TextProps, key?: string): void {
    const l = tree.find(this.doc.layers, id);
    if (l?.type !== 'text') return;
    // El texto crece hacia donde corresponde según la alineación, no siempre desde el centro.
    const a = renderText(l.text);
    const b = renderText(text);
    const dx = text.align === 'left' ? (b.w - a.w) / 2 : text.align === 'right' ? (a.w - b.w) / 2 : 0;
    const dy = (b.h - a.h) / 2;
    const cos = Math.cos(l.angle);
    const sin = Math.sin(l.angle);
    const name = l.name === textName(l.text.text) ? textName(text.text) : l.name;
    this.updateLayer(
      id,
      { text, name, cx: l.cx + dx * cos - dy * sin, cy: l.cy + dx * sin + dy * cos } as Partial<Layer>,
      'Editar texto',
      key,
    );
    void this.ensureFont(id);
  },

  /** Redibuja el texto cuando termina de bajar su fuente. */
  async ensureFont(id: string): Promise<void> {
    const l = get().doc && tree.find(this.doc.layers, id);
    if (!l || l.type !== 'text' || !(await loadFont(l.text))) return;
    const now = get().doc && tree.find(this.doc.layers, id);
    if (now && now.type === 'text' && now.text === l.text)
      this.apply({
        doc: {
          ...this.doc,
          layers: tree.replace(this.doc.layers, id, () => ({ ...now, text: { ...now.text } })),
        },
      });
  },

  remove(id = get().activeId): void {
    if (!id) return;
    this.settle();
    const doc = this.doc;
    const l = tree.find(doc.layers, id);
    if (!l) return;
    if (l.locked) return void uiActions.toast('La capa está bloqueada', 'err');
    const at = tree.locate(doc.layers, id)!;
    const layers = tree.remove(doc.layers, id);
    const sib = tree.childrenOf(layers, at.parent);
    const next = sib[Math.max(0, at.index - 1)]?.id ?? at.parent ?? null;
    this.commit(l.type === 'group' ? 'Eliminar grupo' : 'Eliminar capa', {
      doc: { ...doc, layers },
      activeId: next,
      editMask: false,
    });
  },

  duplicate(id = get().activeId): void {
    if (!id) return;
    this.settle();
    const doc = this.doc;
    const l = tree.find(doc.layers, id);
    const at = l && tree.locate(doc.layers, id);
    if (!l || !at) return;
    const copy = cloneLayer(l);
    this.commit('Duplicar capa', {
      doc: {
        ...doc,
        layers: tree.insert(doc.layers, [{ ...copy, name: `${l.name} copia` }], at.parent, at.index + 1),
      },
      activeId: copy.id,
      editMask: false,
    });
  },

  move(id: string, parent: string | null, index: number): void {
    this.settle();
    const doc = this.doc;
    const layers = tree.move(doc.layers, id, parent, index);
    if (layers !== doc.layers) this.commit('Ordenar capas', { doc: { ...doc, layers } });
  },

  /** Sube o baja un lugar; en el borde de un grupo, sale de él. */
  nudgeOrder(id: string, dir: 1 | -1): void {
    const at = tree.locate(this.doc.layers, id);
    if (!at) return;
    const n = tree.childrenOf(this.doc.layers, at.parent).length;
    const to = at.index + dir;
    if (to >= 0 && to < n) return this.move(id, at.parent, dir > 0 ? to + 1 : to);
    if (!at.parent) return;
    const g = tree.locate(this.doc.layers, at.parent)!;
    this.move(id, g.parent, dir > 0 ? g.index + 1 : g.index);
  },

  /** Mete la capa activa en un grupo nuevo. */
  group(id = get().activeId): void {
    if (!id) return;
    this.settle();
    const doc = this.doc;
    const l = tree.find(doc.layers, id);
    if (!l) return;
    const g: GroupLayer = {
      ...base(tree.nextName(doc.layers, 'Grupo')),
      type: 'group',
      open: true,
      children: [{ ...l, clip: false }],
    };
    this.commit('Agrupar', {
      doc: { ...doc, layers: tree.replace(doc.layers, id, () => g) },
      activeId: g.id,
    });
  },

  ungroup(id = get().activeId): void {
    if (!id) return;
    this.settle();
    const doc = this.doc;
    const g = tree.find(doc.layers, id);
    const at = tree.locate(doc.layers, id);
    if (g?.type !== 'group' || !at) return;
    const layers = tree.insert(tree.remove(doc.layers, id), g.children, at.parent, at.index);
    this.commit('Desagrupar', {
      doc: { ...doc, layers },
      activeId: g.children[g.children.length - 1]?.id ?? null,
    });
  },

  /** Convierte texto o grupo en píxeles. */
  rasterize(id = get().activeId): void {
    if (!id) return;
    this.settle();
    const l = tree.find(this.doc.layers, id);
    if (!l || l.type === 'raster' || l.type === 'adjust') return;
    const r = flat(this.doc, [
      { ...l, opacity: 1, blend: 'source-over', visible: true, clip: false, mask: null },
    ]);
    const n: RasterLayer = { ...pickBase(l), type: 'raster', ...r };
    this.commit('Convertir en imagen', {
      doc: { ...this.doc, layers: tree.replace(this.doc.layers, id, () => n) },
    });
  },

  /** Combina la capa con la de abajo (o el contenido del grupo). */
  mergeDown(id = get().activeId): void {
    if (!id) return;
    this.settle();
    const doc = this.doc;
    const l = tree.find(doc.layers, id);
    const at = tree.locate(doc.layers, id);
    if (!l || !at) return;
    if (l.type === 'group') return this.rasterize(id);
    const sib = tree.childrenOf(doc.layers, at.parent);
    const below = sib[at.index - 1];
    if (!below) return void uiActions.toast('No hay una capa debajo para combinar');
    if (below.type === 'adjust')
      return void uiActions.toast('La capa de abajo es un ajuste: combiná primero esa capa', 'err');
    if (below.locked || l.locked) return void uiActions.toast('Hay una capa bloqueada', 'err');
    const r = flat(doc, [
      { ...below, opacity: 1, blend: 'source-over', visible: true, clip: false },
      { ...l, visible: true },
    ]);
    const n: RasterLayer = { ...pickBase(below), mask: null, type: 'raster', ...r };
    const layers = tree.replace(tree.remove(doc.layers, id), below.id, () => n);
    this.commit('Combinar hacia abajo', { doc: { ...doc, layers }, activeId: n.id, editMask: false });
  },

  /** Junta todo lo visible en una sola capa. */
  flatten(): void {
    this.settle();
    const doc = this.doc;
    const n = makeRaster('Fondo', new Bitmap(renderRegion(doc.layers, this.docRect)));
    this.commit('Acoplar imagen', { doc: { ...doc, layers: [n] }, activeId: n.id, editMask: false });
  },

  /** Copia de todo lo visible como capa nueva, arriba. */
  stampVisible(): void {
    this.settle();
    const n = makeRaster(
      tree.nextName(this.doc.layers, 'Visible'),
      new Bitmap(renderRegion(this.doc.layers, this.docRect)),
    );
    this.commit('Copia de lo visible', {
      doc: { ...this.doc, layers: [...this.doc.layers, n] },
      activeId: n.id,
      editMask: false,
    });
  },

  // ---------- máscaras ----------

  /** Agrega una máscara: desde la selección si hay, o toda visible. */
  addMask(id = get().activeId, hide = false): void {
    const l = id ? tree.find(this.doc.layers, id) : null;
    const { sel } = get();
    if (!l) return;
    if (sel) return this.maskWith(l.id, sel, 'Agregar máscara');
    if (l.mask) return;
    this.settle();
    const mask: LayerMask = { bmp: new Bitmap([1, 1]), x: 0, y: 0, outside: hide ? 0 : 1, enabled: true };
    if (!hide) fillMask(mask.bmp, rect(0, 0, 1, 1));
    this.updateMask(l.id, mask, 'Agregar máscara');
  },

  /** Deja visible solo lo que está en la selección. Si ya había máscara, se queda con lo que muestran las dos. */
  maskWith(id: string, sel: Selection, label: string): void {
    this.settle();
    const old = tree.find(this.doc.layers, id)?.mask;
    const mask = maskFromSelection(sel);
    if (old) {
      const r = rect(mask.x, mask.y, mask.bmp.w, mask.bmp.h);
      const keep = ctx2d(createCanvas(r.w, r.h), true);
      if (old.outside) {
        keep.fillStyle = '#fff';
        keep.fillRect(0, 0, r.w, r.h);
        keep.clearRect(old.x - r.x, old.y - r.y, old.bmp.w, old.bmp.h);
      }
      keep.drawImage(old.bmp.canvas, old.x - r.x, old.y - r.y);
      const g = mask.bmp.ctx;
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(keep.canvas, 0, 0);
      g.globalCompositeOperation = 'source-over';
    }
    this.updateMask(id, mask, label);
  },

  /** Pone una máscara y pasa a editarla. */
  updateMask(id: string, mask: LayerMask, label: string): void {
    this.commit(label, {
      doc: { ...this.doc, layers: tree.replace(this.doc.layers, id, (x) => ({ ...x, mask })) },
      sel: null,
      activeId: id,
      editMask: true,
    });
  },

  invertMask(id = get().activeId): void {
    const l = tree.find(this.doc.layers, id);
    if (!l?.mask) return;
    this.settle();
    const m = l.mask;
    const bmp = new Bitmap([m.bmp.w, m.bmp.h]);
    fillMask(bmp, rect(0, 0, bmp.w, bmp.h));
    bmp.ctx.globalCompositeOperation = 'destination-out';
    bmp.ctx.drawImage(m.bmp.canvas, 0, 0);
    bmp.ctx.globalCompositeOperation = 'source-over';
    this.updateLayer(l.id, { mask: { ...m, bmp, outside: m.outside ? 0 : 1 } }, 'Invertir máscara');
  },

  /** Aplica la máscara a los píxeles (solo capas de imagen) o la descarta. */
  removeMask(id = get().activeId, apply = false): void {
    const l = tree.find(this.doc.layers, id);
    if (!l?.mask) return;
    this.settle();
    if (apply && l.type !== 'raster')
      return void uiActions.toast('Solo se puede aplicar la máscara a una capa de imagen', 'err');
    if (apply && l.type === 'raster') {
      const r = flat(this.doc, [{ ...l, opacity: 1, blend: 'source-over', visible: true, clip: false }]);
      return this.updateLayer(l.id, { ...r, mask: null } as Partial<Layer>, 'Aplicar máscara');
    }
    this.updateLayer(l.id, { mask: null }, 'Quitar máscara');
  },

  // ---------- selección ----------

  setSelection(sel: Selection | null, label = 'Selección'): void {
    if (sel === get().sel) return;
    this.commit(label, { sel });
  },
  selectAll(): void {
    this.setSelection(selectAll(this.doc.width, this.doc.height), 'Seleccionar todo');
  },

  // ---------- copiar y pegar ----------

  /** Copia lo seleccionado (o toda la capa) de la capa activa. `merged`: de todo lo visible. */
  copy(merged = false): boolean {
    this.settle();
    const c = this.grab(merged);
    if (!c) return false;
    clipboard = c;
    useEditor.setState((s) => ({ clip: s.clip + 1 }));
    return true;
  },

  /** Píxeles seleccionados como canvas y su posición. */
  grab(merged = false): { canvas: HTMLCanvasElement; x: number; y: number } | null {
    const { sel } = get();
    const l = this.active();
    if (!merged && (!l || l.type === 'adjust')) {
      uiActions.toast('Elegí una capa con contenido', 'err');
      return null;
    }
    const bounds = merged ? this.docRect : intersect(layerBounds(l!) ?? this.docRect, this.docRect);
    const r = sel ? intersect(bounds, sel.bounds) : bounds;
    if (isEmpty(r)) {
      uiActions.toast('No hay nada para copiar ahí', 'err');
      return null;
    }
    const R = rect(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w), Math.ceil(r.h));
    const canvas = renderRegion(
      merged ? this.doc.layers : [{ ...l!, opacity: 1, blend: 'source-over', visible: true, clip: false }],
      R,
    );
    if (sel) {
      const g = ctx2d(canvas, true);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(selectionCanvas(sel, R), 0, 0);
      g.globalCompositeOperation = 'source-over';
    }
    return { canvas, x: R.x, y: R.y };
  },

  get hasClipboard(): boolean {
    return clipboard !== null;
  },

  paste(): void {
    if (!clipboard) return void uiActions.toast('Primero copiá algo');
    this.settle();
    const { canvas, x, y } = clipboard;
    const r = this.docRect;
    // Si quedó fuera de este documento (se copió de otro), va al centro.
    const inside = !isEmpty(intersect(rect(x, y, canvas.width, canvas.height), r));
    this.addLayers(
      [
        makeRaster(
          tree.nextName(this.doc.layers, 'Capa'),
          Bitmap.from(canvas, canvas.width, canvas.height),
          inside ? x : Math.round((r.w - canvas.width) / 2),
          inside ? y : Math.round((r.h - canvas.height) / 2),
        ),
      ],
      'Pegar',
      { sel: null },
    );
  },

  /** Agrega una imagen como capa, centrada y ajustada si no entra. */
  placeImage(src: HTMLCanvasElement, name: string): void {
    const { width, height } = this.doc;
    const s = Math.min(1, width / src.width, height / src.height);
    const w = Math.max(1, Math.round(src.width * s));
    const h = Math.max(1, Math.round(src.height * s));
    const bmp = s < 1 ? Bitmap.from(src, w, h) : new Bitmap(src);
    this.addLayers(
      [makeRaster(name, bmp, Math.round((width - w) / 2), Math.round((height - h) / 2))],
      'Agregar imagen',
    );
  },

  /** Copia o corta lo seleccionado a una capa nueva. */
  toNewLayer(cut = false): void {
    this.settle();
    const c = this.grab();
    if (!c) return;
    const l = this.active()!;
    let doc = this.doc;
    if (cut) {
      if (l.type !== 'raster')
        return void uiActions.toast('Solo se puede cortar de una capa de imagen', 'err');
      if (l.locked) return void uiActions.toast('La capa está bloqueada', 'err');
      doc = { ...doc, layers: tree.replace(doc.layers, l.id, () => ({ ...l, bmp: this.cutBitmap(l) })) };
    }
    this.addLayers(
      [makeRaster(tree.nextName(doc.layers, 'Capa'), new Bitmap(c.canvas), c.x, c.y)],
      cut ? 'Cortar a capa nueva' : 'Copiar a capa nueva',
      { doc, sel: null },
    );
  },

  /** Copia del bitmap de una capa sin lo seleccionado. */
  cutBitmap(l: RasterLayer): Bitmap {
    const sel = get().sel;
    const bmp = sel ? l.bmp.clone() : new Bitmap([1, 1]);
    if (sel) {
      const g = bmp.ctx;
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(selectionCanvas(sel, sel.bounds), sel.bounds.x - l.x, sel.bounds.y - l.y);
      g.globalCompositeOperation = 'source-over';
      bmp.touch();
    }
    return bmp;
  },

  /** Borra lo seleccionado; sin selección, elimina la capa. */
  deleteSelected(): void {
    const { sel } = get();
    const l = this.active();
    if (!sel) return this.remove();
    if (!l) return;
    this.settle();
    if (l.locked) return void uiActions.toast('La capa está bloqueada', 'err');
    if (l.type !== 'raster')
      return void uiActions.toast(
        'Para borrar una parte, convertí la capa en imagen o usá una máscara',
        'err',
      );
    this.updateLayer(l.id, { bmp: this.cutBitmap(l) } as Partial<Layer>, 'Borrar selección');
  },

  cut(): boolean {
    const ok = this.copy();
    if (ok) this.deleteSelected();
    return ok;
  },

  // ---------- documento ----------

  /** Recorta (o agranda) el lienzo a un rectángulo, con giro opcional alrededor de su centro. */
  crop(r: Rect, angle = 0): void {
    const w = Math.max(1, Math.round(r.w));
    const h = Math.max(1, Math.round(r.h));
    const doc = this.doc;
    if (!angle) {
      const x = Math.round(r.x);
      const y = Math.round(r.y);
      const layers = mapLayers(doc.layers, (l) => shift(l, -x, -y));
      return this.commit('Recortar', { doc: { ...doc, width: w, height: h, layers }, sel: null });
    }
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const c = Math.cos(-angle);
    const s = Math.sin(-angle);
    const m: Matrix = [c, s, -s, c, w / 2 - c * cx + s * cy, h / 2 - s * cx - c * cy];
    const layers = mapLayers(doc.layers, (l) => transformLayer(l, m));
    this.commit('Recortar y enderezar', { doc: { ...doc, width: w, height: h, layers }, sel: null });
  },

  /** Gira 90° o refleja todo el documento. */
  transformDoc(kind: 'cw' | 'ccw' | '180' | 'h' | 'v'): void {
    this.settle();
    const { width: w, height: h } = this.doc;
    const m: Matrix = {
      cw: [0, 1, -1, 0, h, 0],
      ccw: [0, -1, 1, 0, 0, w],
      '180': [-1, 0, 0, -1, w, h],
      h: [-1, 0, 0, 1, w, 0],
      v: [1, 0, 0, -1, 0, h],
    }[kind] as unknown as Matrix;
    const side = kind === 'cw' || kind === 'ccw';
    if ((kind === 'h' || kind === 'v') && [...tree.walk(this.doc.layers)].some((l) => l.type === 'text'))
      uiActions.toast('Los textos cambian de lugar pero no se dan vuelta');
    this.commit(kind === 'h' || kind === 'v' ? 'Reflejar imagen' : 'Girar imagen', {
      doc: {
        ...this.doc,
        width: side ? h : w,
        height: side ? w : h,
        layers: mapLayers(this.doc.layers, (l) => transformLayer(l, m)),
      },
      sel: null,
    });
  },

  /** Cambia el tamaño de la imagen, con todas las capas. */
  resizeImage(w: number, h: number): void {
    this.settle();
    const m: Matrix = [w / this.doc.width, 0, 0, h / this.doc.height, 0, 0];
    this.commit('Tamaño de imagen', {
      doc: {
        ...this.doc,
        width: w,
        height: h,
        layers: mapLayers(this.doc.layers, (l) => transformLayer(l, m)),
      },
      sel: null,
    });
  },

  rename(name: string): void {
    if (name.trim() && name !== this.doc.name) this.apply({ doc: { ...this.doc, name: name.trim() } });
  },
};

let mergeKey: string | null = null;
let clipboard: { canvas: HTMLCanvasElement; x: number; y: number } | null = null;

const cancelers = new Set<() => boolean>();
/** Para herramientas con algo a medio hacer: "deshacer" llama a fn, que devuelve true si descartó algo. */
export function onUndoPending(fn: () => boolean): () => void {
  cancelers.add(fn);
  return () => cancelers.delete(fn);
}

const textName = (t: string): string => t.replace(/\s+/g, ' ').trim().slice(0, 24) || 'Texto';

const pickBase = (l: Layer) => ({
  id: l.id,
  name: l.name,
  visible: l.visible,
  opacity: l.opacity,
  blend: l.blend,
  locked: l.locked,
  clip: l.clip,
  mask: l.mask,
});

function cloneLayer(l: Layer): Layer {
  const mask = l.mask ? { ...l.mask, bmp: l.mask.bmp.clone() } : null;
  if (l.type === 'raster') return { ...l, id: newId(), mask, bmp: l.bmp.clone() };
  if (l.type === 'group') return { ...l, id: newId(), mask, children: l.children.map(cloneLayer) };
  return { ...l, id: newId(), mask };
}

/** Dibuja capas a tamaño real en la zona que ocupan. */
function flat(doc: Doc, layers: Layer[]): { bmp: Bitmap; x: number; y: number } {
  let r: Rect | null = null;
  for (const l of layers) {
    const b = layerBounds(l);
    if (b) r = union(r, b);
  }
  r = isEmpty(r) ? rect(0, 0, 1, 1) : r!;
  const R = rect(Math.floor(r.x), Math.floor(r.y), 0, 0);
  R.w = Math.ceil(r.x + r.w) - R.x;
  R.h = Math.ceil(r.y + r.h) - R.y;
  // Lo que sobresale muchísimo del documento se recorta para no gastar memoria.
  const limit = rect(-doc.width, -doc.height, doc.width * 3, doc.height * 3);
  const k = intersect(R, limit);
  return { bmp: new Bitmap(renderRegion(layers, k)), x: k.x, y: k.y };
}

export function fillMask(b: Bitmap, r: Rect): void {
  b.ctx.fillStyle = '#fff';
  b.ctx.fillRect(r.x, r.y, r.w, r.h);
  b.touch(r);
}

export function maskFromSelection(sel: Selection): LayerMask {
  return {
    bmp: new Bitmap(selectionCanvas(sel, sel.bounds)),
    x: sel.bounds.x,
    y: sel.bounds.y,
    outside: 0,
    enabled: true,
  };
}

export const mapLayers = (layers: readonly Layer[], fn: (l: Layer) => Layer): Layer[] =>
  layers.map((l) => {
    const n = fn(l);
    return n.type === 'group' ? { ...n, children: mapLayers(n.children, fn) } : n;
  });

/** Mueve una capa y su máscara (sin entrar en los grupos: eso lo hace mapLayers). */
export function shift(l: Layer, dx: number, dy: number): Layer {
  const mask = l.mask ? { ...l.mask, x: l.mask.x + dx, y: l.mask.y + dy } : null;
  if (l.type === 'raster') return { ...l, mask, x: l.x + dx, y: l.y + dy };
  if (l.type === 'text') return { ...l, mask, cx: l.cx + dx, cy: l.cy + dy };
  return { ...l, mask };
}

function warp(bmp: Bitmap, x: number, y: number, m: Matrix): { bmp: Bitmap; x: number; y: number } {
  const [a, b, c, d, e, f] = m;
  const pts = [
    [x, y],
    [x + bmp.w, y],
    [x, y + bmp.h],
    [x + bmp.w, y + bmp.h],
  ].map(([px, py]) => [a * px! + c * py! + e, b * px! + d * py! + f] as const);
  // Se redondea lo que por error de cálculo quedó a una milésima de un entero.
  const lo = (v: number) => Math.floor(v + 1e-3);
  const hi = (v: number) => Math.ceil(v - 1e-3);
  const x0 = lo(Math.min(...pts.map((p) => p[0])));
  const y0 = lo(Math.min(...pts.map((p) => p[1])));
  const w = Math.max(1, hi(Math.max(...pts.map((p) => p[0]))) - x0);
  const h = Math.max(1, hi(Math.max(...pts.map((p) => p[1]))) - y0);
  const out = new Bitmap([w, h]);
  const s = Math.sqrt(Math.abs(a * d - b * c));
  const exact =
    Math.abs(s - 1) < 1e-9 && Math.abs(a * b) < 1e-12 && Number.isInteger(e) && Number.isInteger(f);
  const g = out.ctx;
  g.imageSmoothingEnabled = !exact;
  g.imageSmoothingQuality = 'high';
  g.setTransform(a, b, c, d, e - x0, f - y0);
  g.drawImage(bmp.canvas, x, y);
  g.setTransform(1, 0, 0, 1, 0, 0);
  return { bmp: out, x: x0, y: y0 };
}

/** Aplica una transformación a los píxeles de una capa y su máscara (sin entrar en los grupos). */
export function transformLayer(l: Layer, m: Matrix): Layer {
  if (m[0] === 1 && !m[1] && !m[2] && m[3] === 1 && Number.isInteger(m[4]) && Number.isInteger(m[5]))
    return shift(l, m[4], m[5]);
  const mask = l.mask ? { ...l.mask, ...warp(l.mask.bmp, l.mask.x, l.mask.y, m) } : null;
  if (l.type === 'raster') return { ...l, mask, ...warp(l.bmp, l.x, l.y, m) };
  if (l.type === 'text') {
    const flip = m[0] * m[3] - m[1] * m[2] < 0;
    const s = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    return {
      ...l,
      mask,
      cx: m[0] * l.cx + m[2] * l.cy + m[4],
      cy: m[1] * l.cx + m[3] * l.cy + m[5],
      angle: flip ? -l.angle : l.angle + Math.atan2(m[1], m[0]),
      text: Math.abs(s - 1) < 1e-6 ? l.text : { ...l.text, size: Math.max(1, l.text.size * s) },
    };
  }
  return { ...l, mask };
}

/** Documento nuevo con fondo blanco, de color o transparente. */
export function newDoc(name: string, w: number, h: number, bg: string | null): Doc {
  const bmp = new Bitmap(bg ? [w, h] : [1, 1]);
  if (bg) {
    bmp.ctx.fillStyle = bg;
    bmp.ctx.fillRect(0, 0, w, h);
  }
  return { id: uid('d'), name, width: w, height: h, layers: [makeRaster(bg ? 'Fondo' : 'Capa 1', bmp)] };
}

/** Documento a partir de una imagen; si supera el máximo, se achica. */
export function docFromImage(name: string, src: CanvasImageSource, w: number, h: number): Doc {
  const s = Math.min(1, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_AREA / (w * h)));
  const W = Math.round(w * s);
  const H = Math.round(h * s);
  const c = createCanvas(W, H);
  const g = ctx2d(c, true);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, W, H);
  return { id: uid('d'), name, width: W, height: H, layers: [makeRaster('Foto', new Bitmap(c))] };
}
