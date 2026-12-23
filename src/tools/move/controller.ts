// Mover y transformar. Mover queda hecho al soltar; escalar y girar se acumulan hasta confirmar, para que
// los píxeles se recalculen una sola vez y no pierdan calidad.
import { create } from 'zustand';
import { Bitmap } from '@/core/bitmap';
import { layerBounds, renderRegion } from '@/core/compose';
import {
  damage,
  editor,
  makeRaster,
  mapLayers,
  onSettle,
  onUndoPending,
  transformLayer,
  useEditor,
  type Snapshot,
} from '@/core/editor';
import { apply, around, intersect, invert, isEmpty, mapRect, rect, rotation, union } from '@/core/rect';
import { fromPath, selectionCanvas } from '@/core/selection';
import { uiActions } from '@/core/store';
import { renderText } from '@/core/text';
import * as tree from '@/core/tree';
import type { Layer, Rect } from '@/core/types';
import { ctx2d } from '@/core/util';
import { view } from '@/core/view';
import { drawHandle, redrawOverlay, twoTone } from '../overlay';
import type { ToolController, ToolPoint } from '../types';
import {
  boxMatrix,
  delta,
  handlePoint,
  HANDLES,
  scaleTo,
  snap1D,
  snapAngle,
  type Box,
  type HandleId,
} from './transform';

interface Session {
  layerId: string;
  from: Box;
  box: Box;
  /** Había una selección: se mueve lo seleccionado, separado en una capa provisoria. */
  float: { start: Snapshot; hostId: string } | null;
}

export const useTransform = create<{ session: Session | null; keepRatio: boolean }>(() => ({
  session: null,
  keepRatio: true,
}));
const session = () => useTransform.getState().session;

export function boxOf(l: Layer): Box | null {
  if (l.type === 'text') {
    const b = renderText(l.text);
    return { w: b.w, h: b.h, cx: l.cx, cy: l.cy, angle: l.angle, sx: 1, sy: 1 };
  }
  let r = layerBounds(l);
  // Un ajuste con máscara se mueve por su máscara.
  if (!r && l.mask && !l.mask.outside) r = rect(l.mask.x, l.mask.y, l.mask.bmp.w, l.mask.bmp.h);
  if (!r || r.w < 2 || r.h < 2) return null;
  return { w: r.w, h: r.h, cx: r.x + r.w / 2, cy: r.y + r.h / 2, angle: 0, sx: 1, sy: 1 };
}

/** Caja que se muestra: la de la transformación en curso o la de la capa activa. */
function currentBox(): Box | null {
  const s = session();
  if (s) return s.box;
  const { sel } = editor.state;
  const l = editor.active();
  if (!l || !l.visible) return null;
  if (sel && l.type === 'raster') {
    const b = layerBounds(l);
    const r = b && intersect(b, sel.bounds);
    return r && !isEmpty(r)
      ? { w: r.w, h: r.h, cx: r.x + r.w / 2, cy: r.y + r.h / 2, angle: 0, sx: 1, sy: 1 }
      : null;
  }
  return boxOf(l);
}

function begin(): Session | null {
  const s = session();
  if (s) return s;
  const l = editor.active();
  if (!l) return null;
  if (l.locked) {
    uiActions.toast('La capa está bloqueada', 'err');
    return null;
  }
  const box = currentBox();
  if (!box) {
    if (l.type === 'adjust') uiActions.toast('Este ajuste afecta toda la imagen: no hay nada para mover');
    return null;
  }
  const { sel, doc } = editor.state;
  let next: Session = { layerId: l.id, from: box, box, float: null };
  if (sel && l.type === 'raster' && doc) {
    const start = editor.snapshot();
    const c = editor.grab();
    if (!c) return null;
    const f = {
      ...makeRaster('Selección', new Bitmap(c.canvas), c.x, c.y),
      blend: l.blend,
      opacity: l.opacity,
    };
    const at = tree.locate(doc.layers, l.id)!;
    const hole = tree.replace(doc.layers, l.id, () => ({ ...l, bmp: editor.cutBitmap(l) }));
    editor.apply({ doc: { ...doc, layers: tree.insert(hole, [f], at.parent, at.index + 1) } });
    next = { layerId: f.id, from: box, box, float: { start, hostId: l.id } };
  }
  useTransform.setState({ session: next });
  return next;
}

function update(box: Box): void {
  const s = session();
  if (!s) return;
  useTransform.setState({ session: { ...s, box } });
  useEditor.setState({ preview: new Map([[s.layerId, delta(s.from, box)]]) });
  damage();
  redrawOverlay();
}

const same = (a: Box, b: Box) =>
  a.cx === b.cx && a.cy === b.cy && a.angle === b.angle && a.sx === b.sx && a.sy === b.sy;

export function cancelTransform(): boolean {
  const s = session();
  if (!s) return false;
  useTransform.setState({ session: null });
  useEditor.setState({ preview: null });
  if (s.float) editor.apply(s.float.start);
  damage();
  redrawOverlay();
  return true;
}

export function confirmTransform(): void {
  const s = session();
  if (!s) return;
  if (same(s.from, s.box)) return void cancelTransform();
  const m = delta(s.from, s.box);
  useTransform.setState({ session: null });
  useEditor.setState({ preview: null });
  const label =
    s.box.angle === s.from.angle && s.box.sx === s.from.sx && s.box.sy === s.from.sy
      ? 'Mover'
      : 'Transformar';
  const { doc } = editor;
  if (!s.float) {
    const l = tree.find(doc.layers, s.layerId)!;
    const [n] = mapLayers([l], (x) => transformLayer(x, m));
    editor.commit(label, { doc: { ...doc, layers: tree.replace(doc.layers, l.id, () => n!) } });
    return redrawOverlay();
  }
  // Lo que flotaba vuelve a su capa, y la selección lo acompaña.
  const { start, hostId } = s.float;
  const host = tree.find(doc.layers, hostId);
  const piece = tree.find(doc.layers, s.layerId);
  if (host?.type !== 'raster' || piece?.type !== 'raster') return void editor.apply(start);
  const moved = transformLayer({ ...piece, opacity: 1, blend: 'source-over' }, m);
  const plain = {
    ...host,
    opacity: 1,
    blend: 'source-over' as const,
    mask: null,
    clip: false,
    visible: true,
  };
  const r = intersect(
    union(layerBounds(host), layerBounds(moved)),
    rect(-doc.width, -doc.height, doc.width * 3, doc.height * 3),
  );
  const bmp = new Bitmap(renderRegion([plain, moved], r));
  const layers = tree.replace(tree.remove(doc.layers, piece.id), hostId, () => ({
    ...host,
    bmp,
    x: r.x,
    y: r.y,
  }));
  const sel = start.sel!;
  const src = selectionCanvas(sel, sel.bounds);
  const next = fromPath(doc.width, doc.height, mapRect(m, sel.bounds), (g) => {
    g.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    g.drawImage(src, sel.bounds.x, sel.bounds.y);
  });
  editor.commit(label, { doc: { ...doc, layers }, sel: next, activeId: hostId }, { before: start });
  redrawOverlay();
}

/** Cambia la caja desde los botones (girar 90°, reflejar, centrar, ajustar). */
export function adjustBox(fn: (b: Box, doc: Rect) => Box): void {
  const s = begin();
  if (s) update(fn(s.box, editor.docRect));
}
/** Igual, pero queda hecho en el momento si no había nada pendiente. */
export function quickAdjust(fn: (b: Box, doc: Rect) => Box): void {
  const had = session() !== null;
  adjustBox(fn);
  if (!had) confirmTransform();
}

/** Capa visible más alta con algo pintado en ese punto. */
export function pick(x: number, y: number): Layer | null {
  const px = rect(Math.floor(x), Math.floor(y), 1, 1);
  const search = (layers: readonly Layer[]): Layer | null => {
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i]!;
      if (!l.visible || l.type === 'adjust') continue;
      if (l.type === 'group') {
        const r = search(l.children);
        if (r) return r;
        continue;
      }
      const c = renderRegion([{ ...l, clip: false, opacity: 1, blend: 'source-over' }], px);
      if (ctx2d(c, true).getImageData(0, 0, 1, 1).data[3]! > 25) return l;
    }
    return null;
  };
  return search(editor.doc.layers);
}

const ROTATE_GAP = 34;

/** Lugar del control de girar: debajo de la caja (o arriba si abajo no entra). */
function rotatePoint(b: Box): [number, number] {
  const at = (hy: number): [number, number] => {
    const [x, y] = view.toScreen(...handlePoint(b, 0, hy));
    const [cx, cy] = view.toScreen(b.cx, b.cy);
    const d = Math.hypot(x - cx, y - cy) || 1;
    return [x + ((x - cx) / d) * ROTATE_GAP, y + ((y - cy) / d) * ROTATE_GAP];
  };
  const { vw, vh } = view.state;
  const inside = ([x, y]: [number, number]) => x > 14 && y > 14 && x < vw - 14 && y < vh - 64;
  const bottom = at(1);
  if (inside(bottom)) return bottom;
  const top = at(-1);
  if (inside(top)) return top;
  // La capa ocupa toda la pantalla: el control va adentro, sobre el borde de abajo visible.
  const [cx] = view.toScreen(b.cx, b.cy);
  return [Math.min(vw - 24, Math.max(24, cx)), Math.min(vh - 80, Math.max(24, bottom[1] - ROTATE_GAP * 2))];
}

function hit(p: ToolPoint): HandleId | 'move' | null {
  const b = currentBox();
  if (!b) return null;
  const R = p.touch ? 24 : 11;
  const [rx, ry] = rotatePoint(b);
  if (Math.hypot(p.sx - rx, p.sy - ry) <= R) return 'rotate';
  let best: HandleId | null = null;
  let min = R;
  const [ax, ay] = view.toScreen(...handlePoint(b, -1, -1));
  const [bx, by] = view.toScreen(...handlePoint(b, 1, 1));
  const small = Math.min(Math.abs(bx - ax), Math.abs(by - ay)) < 60;
  for (const [id, [hx, hy]] of Object.entries(HANDLES) as [
    Exclude<HandleId, 'rotate'>,
    readonly [number, number],
  ][]) {
    if ((!hx || !hy) && (small || editor.active()?.type === 'text')) continue;
    const [x, y] = view.toScreen(...handlePoint(b, hx, hy));
    const d = Math.hypot(p.sx - x, p.sy - y);
    if (d < min) {
      min = d;
      best = id;
    }
  }
  if (best) return best;
  const [lx, ly] = apply(invert(boxMatrix(b)), p.x, p.y);
  return lx >= 0 && ly >= 0 && lx <= b.w && ly <= b.h ? 'move' : null;
}

let drag: { kind: HandleId | 'move'; at: ToolPoint; box: Box; started: boolean; pending: boolean } | null =
  null;
let guides: { x: number | null; y: number | null } = { x: null, y: null };

onSettle(() => confirmTransform());
onUndoPending(() => cancelTransform());

export const controller: ToolController = {
  activate: redrawOverlay,
  down(p) {
    const kind = hit(p) ?? 'move';
    const box = currentBox();
    drag = { kind, at: p, box: box ?? ({} as Box), started: false, pending: session() !== null };
  },
  move(p) {
    if (!drag) return;
    if (!drag.started) {
      if (Math.hypot(p.sx - drag.at.sx, p.sy - drag.at.sy) < (p.touch ? 6 : 2)) return;
      const s = begin();
      if (!s) {
        drag = null;
        return;
      }
      drag.started = true;
      drag.box = s.box;
    }
    const { box: b, at } = drag;
    if (drag.kind === 'move') {
      let dx = p.x - at.x;
      let dy = p.y - at.y;
      if (p.shift) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      // Mover solo, sin escalar ni girar, va de a píxeles enteros: no toca la calidad.
      const straight = b.angle === 0 && b.sx === 1 && b.sy === 1;
      if (straight) {
        dx = Math.round(dx);
        dy = Math.round(dy);
      }
      guides = { x: null, y: null };
      if (!p.ctrl) {
        const tol = 7 / view.state.z;
        const r = mapRect(boxMatrix(b), rect(0, 0, b.w, b.h));
        const { width: W, height: H } = editor.doc;
        const sx = snap1D([r.x + dx, r.x + r.w / 2 + dx, r.x + r.w + dx], [0, W / 2, W], tol);
        const sy = snap1D([r.y + dy, r.y + r.h / 2 + dy, r.y + r.h + dy], [0, H / 2, H], tol);
        dx += straight ? Math.trunc(sx.d) : sx.d;
        dy += straight ? Math.trunc(sy.d) : sy.d;
        guides = { x: sx.at, y: sy.at };
      }
      return update({ ...b, cx: b.cx + dx, cy: b.cy + dy });
    }
    if (drag.kind === 'rotate') {
      const a0 = Math.atan2(at.y - b.cy, at.x - b.cx);
      const a1 = Math.atan2(p.y - b.cy, p.x - b.cx);
      return update({ ...b, angle: snapAngle(b.angle + a1 - a0, p.shift) });
    }
    const isText = editor.active()?.type === 'text';
    const corner = drag.kind.length === 2;
    const keep = isText || (corner && useTransform.getState().keepRatio !== p.shift);
    // El dedo casi nunca cae justo en la manija: se mantiene la diferencia inicial.
    const [hx, hy] = handlePoint(b, ...HANDLES[drag.kind]);
    const n = scaleTo(b, drag.kind, p.x + hx - at.x, p.y + hy - at.y, { keep, center: p.alt });
    update(isText ? { ...n, sx: Math.abs(n.sx), sy: Math.abs(n.sy) } : n);
  },
  up(p) {
    const d = drag;
    drag = null;
    guides = { x: null, y: null };
    if (d && !d.started) {
      const l = pick(p.x, p.y);
      if (l && l.id !== editor.state.activeId && !d.pending) editor.setActive(l.id);
    } else if (d && d.kind === 'move' && !d.pending) confirmTransform();
    redrawOverlay();
  },
  cancel() {
    if (drag?.started) {
      if (drag.pending) update(drag.box);
      else cancelTransform();
    }
    drag = null;
    guides = { x: null, y: null };
  },
  cursor(p) {
    const k = p && hit(p);
    if (!k) return 'default';
    if (k === 'move') return 'move';
    if (k === 'rotate') return 'grab';
    return k === 'n' || k === 's'
      ? 'ns-resize'
      : k === 'e' || k === 'w'
        ? 'ew-resize'
        : k === 'nw' || k === 'se'
          ? 'nwse-resize'
          : 'nesw-resize';
  },
  key(e) {
    if (e.key === 'Enter' && session()) {
      confirmTransform();
      return true;
    }
    if (e.key === 'Escape' && session()) return cancelTransform();
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || e.ctrlKey || e.metaKey) return false;
    const k = e.shiftKey ? 10 : 1;
    quickAdjust((b) => ({ ...b, cx: b.cx + d[0]! * k, cy: b.cy + d[1]! * k }));
    return true;
  },
  draw(g) {
    const b = currentBox();
    if (!b) return;
    const c = (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    ).map(([x, y]) => view.toScreen(...handlePoint(b, x, y)));
    twoTone(g, () => {
      c.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    });
    const { vw, vh } = view.state;
    g.strokeStyle = '#ff3d9a';
    g.lineWidth = 1;
    if (guides.x !== null) {
      const [x] = view.toScreen(guides.x, 0);
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, vh);
      g.stroke();
    }
    if (guides.y !== null) {
      const [, y] = view.toScreen(0, guides.y);
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(vw, y);
      g.stroke();
    }
    if (editor.active()?.locked) return;
    const small =
      Math.hypot(c[0]![0] - c[1]![0], c[0]![1] - c[1]![1]) < 60 ||
      Math.hypot(c[1]![0] - c[2]![0], c[1]![1] - c[2]![1]) < 60;
    for (const [hx, hy] of Object.values(HANDLES)) {
      if ((!hx || !hy) && (small || editor.active()?.type === 'text')) continue;
      drawHandle(g, ...view.toScreen(...handlePoint(b, hx, hy)), hx && hy ? 'corner' : 'side');
    }
    drawHandle(g, ...rotatePoint(b), 'rotate');
  },
};

export const rotateBy = (a: number) => (b: Box) => ({ ...b, angle: b.angle + a });
export const flipBox = (axis: 'h' | 'v') => (b: Box) =>
  axis === 'h' ? { ...b, sx: -b.sx } : { ...b, sy: -b.sy };
export const centerBox = (b: Box, d: Rect) => ({ ...b, cx: d.w / 2, cy: d.h / 2 });
/** Agranda o achica para que entre justo en el lienzo. */
export function fitBox(b: Box, d: Rect): Box {
  const r = mapRect(around(0, 0, rotation(b.angle)), rect(0, 0, b.w * Math.abs(b.sx), b.h * Math.abs(b.sy)));
  const k = Math.min(d.w / r.w, d.h / r.h);
  return { ...b, sx: b.sx * k, sy: b.sy * k, cx: d.w / 2, cy: d.h / 2 };
}
