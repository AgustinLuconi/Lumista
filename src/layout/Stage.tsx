// Lienzo: dibuja el documento y traduce dedos, lápiz y mouse para la herramienta activa.
import { useEffect, useRef } from 'react';
import { compose } from '@/core/compose';
import { editor, onDamage, useEditor } from '@/core/editor';
import { intersect, isEmpty, rect, roundOut, union } from '@/core/rect';
import type { Selection } from '@/core/selection';
import { uiActions } from '@/core/store';
import type { Rect } from '@/core/types';
import { createCanvas, ctx2d } from '@/core/util';
import { useView, view } from '@/core/view';
import { toolById } from '@/tools/registry';
import { drawSizeHint, redrawOverlay, useOverlay } from '@/tools/overlay';
import { useTools } from '@/tools/state';
import type { ToolPoint } from '@/tools/types';
import { Icon } from '@/ui/icons';
import { SelectionBar } from './SelectionBar';

const FULL = Symbol('todo');

/** Une el lienzo con el DOM. Vive fuera de React: se redibuja por zonas, no por renders. */
class StageRenderer {
  private main: CanvasRenderingContext2D;
  private over: CanvasRenderingContext2D;
  private comp = createCanvas(1, 1);
  private dpr = 1;
  private raf = 0;
  private dirty: Rect | typeof FULL | null = FULL;
  private overDirty = true;
  private checker: CanvasPattern | null = null;
  private ants: { sel: Selection; key: string; r: Rect; on: Uint32Array } | null = null;
  private antsPhase = 0;
  private antsTimer = 0;

  constructor(
    main: HTMLCanvasElement,
    private overlay: HTMLCanvasElement,
  ) {
    this.main = ctx2d(main);
    this.over = ctx2d(overlay);
  }

  resize(w: number, h: number): void {
    // Más de 2 no se nota en una foto y duplica el trabajo en celulares con pantallas muy densas.
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(w * this.dpr));
    const H = Math.max(1, Math.round(h * this.dpr));
    for (const c of [this.main.canvas, this.overlay, this.comp]) {
      c.width = W;
      c.height = H;
    }
    const t = createCanvas(16, 16);
    const g = ctx2d(t);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#d4d7dd';
    g.fillRect(0, 0, 8, 8);
    g.fillRect(8, 8, 8, 8);
    this.checker = this.main.createPattern(t, 'repeat');
    this.invalidate(null);
  }

  /** Zona del documento a redibujar (null = todo). */
  invalidate(r: Rect | null): void {
    if (r && r.w <= 0) return;
    if (!r) this.dirty = FULL;
    else if (this.dirty !== FULL) this.dirty = union(this.dirty, r);
    this.schedule();
  }
  invalidateOverlay(): void {
    this.overDirty = true;
    this.schedule();
  }
  private schedule(): void {
    this.raf ||= requestAnimationFrame(() => {
      this.raf = 0;
      this.frame();
    });
  }
  destroy(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.antsTimer);
    this.raf = -1;
  }

  private frame(): void {
    const { doc, preview, skip, sel } = editor.state;
    if (this.dirty) {
      const d = this.dirty;
      this.dirty = null;
      this.overDirty = true;
      const m = this.main;
      const all = rect(0, 0, m.canvas.width, m.canvas.height);
      if (!doc) m.clearRect(0, 0, all.w, all.h);
      else {
        const { z, tx, ty } = view.state;
        const k = z * this.dpr;
        // El origen va a un píxel entero: al desplazar, la imagen no "tiembla".
        const ox = Math.round(tx * this.dpr);
        const oy = Math.round(ty * this.dpr);
        const page = roundOut(rect(ox, oy, doc.width * k, doc.height * k));
        const vis = intersect(page, all);
        const r =
          d === FULL
            ? vis
            : intersect(vis, roundOut(rect(ox + d.x * k - 2, oy + d.y * k - 2, d.w * k + 4, d.h * k + 4)));
        if (d === FULL) m.clearRect(0, 0, all.w, all.h);
        if (!isEmpty(r)) {
          compose(ctx2d(this.comp, true), doc.layers, [k, 0, 0, k, ox, oy], r, { preview, skip });
          m.save();
          m.beginPath();
          // Borde exacto de la página, aunque termine en medio píxel.
          const e = intersect(
            r,
            rect(ox, oy, Math.max(1, Math.round(doc.width * k)), Math.max(1, Math.round(doc.height * k))),
          );
          m.rect(e.x, e.y, e.w, e.h);
          m.clip();
          m.translate(ox, oy);
          m.fillStyle = this.checker ?? '#fff';
          m.fillRect(r.x - ox, r.y - oy, r.w, r.h);
          m.translate(-ox, -oy);
          m.drawImage(this.comp, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
          m.restore();
        }
      }
    }
    if (this.overDirty) {
      this.overDirty = false;
      const o = this.over;
      o.setTransform(1, 0, 0, 1, 0, 0);
      o.clearRect(0, 0, o.canvas.width, o.canvas.height);
      if (!doc) return;
      o.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (sel && !skip?.has('hormigas')) this.drawAnts(o, sel);
      else this.ants = null;
      o.save();
      toolById(useTools.getState().tool).controller.draw?.(o);
      o.restore();
      const { vw, vh, z } = view.state;
      drawSizeHint(o, vw, vh, z);
      if (this.finger) this.drawLoupe(o, this.finger);
    }
  }

  /** Dedo pintando (null = ninguno): el dedo tapa justo lo que se retoca, así que se muestra al lado. */
  finger: { x: number; y: number } | null = null;

  private drawLoupe(o: CanvasRenderingContext2D, f: { x: number; y: number }): void {
    const R = 56;
    const K = 1.6;
    // Arriba a la izquierda; si el dedo anda por ahí, a la derecha.
    const left = f.x > 170 || f.y > 190;
    const cx = left ? R + 12 : view.state.vw - R - 12;
    const cy = R + 12;
    const d = this.dpr;
    const n = (2 * R) / K;
    o.save();
    o.beginPath();
    o.arc(cx, cy, R, 0, Math.PI * 2);
    o.fillStyle = '#0f0f0f';
    o.fill();
    o.clip();
    o.imageSmoothingEnabled = true;
    for (const c of [this.main.canvas, this.overlay])
      o.drawImage(c, (f.x - n / 2) * d, (f.y - n / 2) * d, n * d, n * d, cx - R, cy - R, 2 * R, 2 * R);
    o.restore();
    o.beginPath();
    o.arc(cx, cy, R, 0, Math.PI * 2);
    o.lineWidth = 3;
    o.strokeStyle = '#fff';
    o.stroke();
  }

  /** Borde animado de la selección. Los píxeles del borde se calculan una vez por vista. */
  private drawAnts(o: CanvasRenderingContext2D, sel: Selection): void {
    const { z, tx, ty, vw, vh } = view.state;
    const key = `${z},${tx},${ty},${vw},${vh}`;
    if (this.ants?.sel !== sel || this.ants.key !== key) {
      const b = sel.bounds;
      const r = intersect(
        roundOut(rect(b.x * z + tx - 2, b.y * z + ty - 2, b.w * z + 4, b.h * z + 4)),
        rect(0, 0, Math.ceil(vw), Math.ceil(vh)),
      );
      const on: number[] = [];
      if (!isEmpty(r)) {
        const W = r.w + 1;
        const H = r.h + 1;
        const inside = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) {
          const dy = Math.floor((y + r.y + 0.5 - ty) / z);
          if (dy < 0 || dy >= sel.h) continue;
          for (let x = 0; x < W; x++) {
            const dx = Math.floor((x + r.x + 0.5 - tx) / z);
            if (dx >= 0 && dx < sel.w && sel.data[dy * sel.w + dx]! > 127) inside[y * W + x] = 1;
          }
        }
        for (let y = 0; y < r.h; y++)
          for (let x = 0; x < r.w; x++) {
            const p = y * W + x;
            const v = inside[p]!;
            const edge =
              v !== inside[p + 1] ||
              v !== inside[p + W] ||
              // Lo que llega al borde de la pantalla también se marca.
              (v && ((x === 0 && r.x === 0) || (y === 0 && r.y === 0)));
            if (edge) on.push(y * r.w + x);
          }
      }
      this.ants = { sel, key, r, on: Uint32Array.from(on) };
    }
    const { r, on } = this.ants;
    if (on.length) {
      const c = createCanvas(r.w, r.h);
      const img = new ImageData(c.width, c.height);
      const px = new Uint32Array(img.data.buffer);
      for (const p of on) {
        const x = p % r.w;
        const y = (p - x) / r.w;
        px[p] = (x + y + this.antsPhase) & 4 ? 0xffffffff : 0xff000000;
      }
      ctx2d(c, true).putImageData(img, 0, 0);
      o.imageSmoothingEnabled = false;
      o.drawImage(c, r.x, r.y, r.w, r.h);
    }
    clearTimeout(this.antsTimer);
    this.antsTimer = window.setTimeout(() => {
      this.antsPhase = (this.antsPhase + 1) & 7;
      if (this.raf >= 0) this.invalidateOverlay();
    }, 130);
  }
}

/** En el celular no están los botones de zoom: aparece al acercar, y un toque vuelve a ver todo. */
function ZoomPill() {
  const z = useView((s) => s.z);
  const fitted = useView((s) => s.fitted);
  if (fitted) return null;
  return (
    <button
      type="button"
      data-over-stage
      aria-label="Ver toda la imagen"
      onClick={() => view.fit()}
      className="absolute top-2.5 right-2.5 flex h-10 items-center gap-1.5 rounded-full border border-line bg-panel/95 px-3 text-[13px] font-semibold tabular-nums wide:hidden"
    >
      <Icon name="fit" className="size-4" />
      {Math.round(z * 100)}%
    </button>
  );
}

export function Stage() {
  const host = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = host.current!;
    const r = new StageRenderer(main.current!, over.current!);
    const ro = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      r.resize(width, height);
      view.resize(width, height);
    });
    ro.observe(el);
    const syncDoc = () => {
      const { doc } = editor.state;
      if (doc) view.setDocSize(doc.width, doc.height);
    };
    syncDoc();
    const offs = [
      onDamage((d) => r.invalidate(d)),
      useView.subscribe(() => r.invalidate(null)),
      useOverlay.subscribe(() => r.invalidateOverlay()),
      useTools.subscribe(() => r.invalidateOverlay()),
      useEditor.subscribe((s, p) => {
        if (s.doc?.width !== p.doc?.width || s.doc?.height !== p.doc?.height || s.doc?.id !== p.doc?.id) {
          syncDoc();
          if (s.doc && s.doc.id !== p.doc?.id) view.fit();
        }
        if (s.sel !== p.sel || s.activeId !== p.activeId || s.rev !== p.rev) r.invalidateOverlay();
      }),
      attachPointers(el, (f) => {
        r.finger = f;
        r.invalidateOverlay();
      }),
    ];
    return () => {
      ro.disconnect();
      offs.forEach((f) => f());
      r.destroy();
    };
  }, []);

  return (
    <main
      ref={host}
      id="stage"
      aria-label="Lienzo"
      className="relative touch-none overflow-hidden bg-stage outline-none [grid-area:stage] wide:rounded-t-[18px]"
      tabIndex={-1}
    >
      <canvas ref={main} className="absolute inset-0 size-full" />
      <canvas ref={over} data-overlay className="absolute inset-0 size-full" />
      <ZoomPill />
      <SelectionBar />
    </main>
  );
}

/** Herramientas donde importa ver qué hay debajo del dedo. */
const LOUPE = new Set(['brush', 'eraser', 'heal', 'clone', 'light', 'erase-object']);

function attachPointers(el: HTMLElement, onFinger: (f: { x: number; y: number } | null) => void): () => void {
  const finger = (p: ToolPoint | null) =>
    onFinger(p?.touch && LOUPE.has(useTools.getState().tool) ? { x: p.sx, y: p.sy } : null);
  const controller = () => toolById(useTools.getState().tool).controller;
  const touches = new Map<number, { x: number; y: number }>();
  let active: number | null = null;
  let startedAt = 0;
  let moved = 0;
  let pan: { id: number; x: number; y: number } | null = null;
  let space = false;
  let gesture: { d: number; cx: number; cy: number; z: number } | null = null;
  let tap = { fingers: 0, t: 0, moved: false };
  let box = el.getBoundingClientRect();

  const point = (e: PointerEvent): ToolPoint => {
    const sx = e.clientX - box.left;
    const sy = e.clientY - box.top;
    const [x, y] = view.toDoc(sx, sy);
    return {
      x,
      y,
      sx,
      sy,
      pressure: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 1,
      shift: e.shiftKey,
      alt: e.altKey,
      ctrl: e.ctrlKey || e.metaKey,
      touch: e.pointerType === 'touch',
    };
  };
  const center = () => {
    const [a, b] = [...touches.values()];
    return { cx: (a!.x + b!.x) / 2, cy: (a!.y + b!.y) / 2, d: Math.hypot(a!.x - b!.x, a!.y - b!.y) };
  };
  const setCursor = (p: ToolPoint | null) => {
    el.style.cursor = pan || space ? 'grab' : (controller().cursor?.(p) ?? 'default');
  };

  const down = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-over-stage]')) return;
    box = el.getBoundingClientRect();
    if (!editor.hasDoc) return;
    // Suelta el foco de los campos de texto para que los atajos y el teclado del celular se cierren.
    if (document.activeElement instanceof HTMLElement && document.activeElement !== el)
      document.activeElement.blur();
    el.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX - box.left, y: e.clientY - box.top });
      tap =
        touches.size === 1
          ? { fingers: 1, t: e.timeStamp, moved: false }
          : { ...tap, fingers: Math.max(tap.fingers, touches.size) };
      if (touches.size === 2) {
        // Segundo dedo: si recién empezaba, el trazo se descarta; si ya venía pintando, se ignora el dedo.
        if (active !== null) {
          if (e.timeStamp - startedAt > 400 && moved > 24) return;
          controller().cancel?.();
          active = null;
          finger(null);
        }
        gesture = { ...center(), z: view.state.z };
        return;
      }
      if (touches.size > 2 || gesture) return;
    } else if (e.button === 1 || space) {
      pan = { id: e.pointerId, x: e.clientX, y: e.clientY };
      return setCursor(null);
    } else if (e.button !== 0) return;
    if (active !== null) return;
    active = e.pointerId;
    startedAt = e.timeStamp;
    moved = 0;
    controller().down?.(point(e));
  };

  const move = (e: PointerEvent) => {
    if (!editor.hasDoc) return;
    if (pan?.id === e.pointerId) {
      view.pan(e.clientX - pan.x, e.clientY - pan.y);
      pan = { ...pan, x: e.clientX, y: e.clientY };
      return;
    }
    const t = touches.get(e.pointerId);
    if (t) {
      const x = e.clientX - box.left;
      const y = e.clientY - box.top;
      const step = Math.hypot(x - t.x, y - t.y);
      moved += step;
      if (moved > 10 || (gesture && step > 3)) tap.moved = true;
      touches.set(e.pointerId, { x, y });
      if (gesture && touches.size >= 2) {
        const n = center();
        view.pinch((view.state.z * n.d) / (gesture.d || 1), gesture.cx, gesture.cy, n.cx, n.cy);
        gesture = { ...n, z: gesture.z };
        return;
      }
    }
    if (active === e.pointerId) {
      const list = e.getCoalescedEvents?.() ?? [];
      const c = controller();
      if (!t) moved += Math.hypot(e.movementX, e.movementY);
      for (const q of list.length ? list : [e]) c.move?.(point(q));
      // Recién al arrastrar: un toque corto no la muestra.
      if (moved > 6) finger(point(e));
    } else if (e.pointerType !== 'touch' && active === null) {
      box = el.getBoundingClientRect();
      const p = point(e);
      controller().hover?.(p);
      setCursor(p);
    }
  };

  const up = (e: PointerEvent) => {
    if (pan?.id === e.pointerId) {
      pan = null;
      return setCursor(null);
    }
    const wasTouch = touches.delete(e.pointerId);
    if (active === e.pointerId) {
      active = null;
      finger(null);
      if (e.type === 'pointercancel') controller().cancel?.();
      else controller().up?.(point(e));
    }
    if (wasTouch && touches.size === 0) {
      gesture = null;
      // Toque corto con dos dedos: deshacer. Con tres: rehacer.
      if (e.type === 'pointerup' && !tap.moved && e.timeStamp - tap.t < 350) {
        const { canUndo, canRedo } = editor.state;
        if (tap.fingers === 2) {
          editor.undo();
          if (canUndo) uiActions.toast('Deshecho');
        } else if (tap.fingers === 3) {
          editor.redo();
          if (canRedo) uiActions.toast('Rehecho');
        }
      }
    } else if (touches.size === 1) gesture = null;
  };

  const leave = () => {
    if (active === null) controller().hover?.(null);
  };
  const wheel = (e: WheelEvent) => {
    if (!editor.hasDoc || (e.target as HTMLElement).closest('[data-over-stage]')) return;
    e.preventDefault();
    const b = el.getBoundingClientRect();
    const line = e.deltaMode === 1 ? 24 : 1;
    // La rueda de un mouse hace zoom; el desplazamiento de dos dedos de un panel táctil, mueve.
    const mouse = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 80);
    if (e.ctrlKey || e.metaKey || mouse) {
      const k = Math.exp((-e.deltaY * line) / (e.ctrlKey && !mouse ? 110 : 420));
      view.zoomAt(view.state.z * k, e.clientX - b.left, e.clientY - b.top);
    } else view.pan(-e.deltaX, -e.deltaY);
    redrawOverlay();
  };
  const key = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || (e.target as HTMLElement).closest?.('input,textarea,select,button,dialog'))
      return;
    e.preventDefault();
    space = e.type === 'keydown';
    setCursor(null);
  };
  const block = (e: Event) => e.preventDefault();

  const ac = new AbortController();
  const { signal } = ac;
  el.addEventListener('pointerdown', down, { signal });
  el.addEventListener('pointermove', move, { signal });
  el.addEventListener('pointerup', up, { signal });
  el.addEventListener('pointercancel', up, { signal });
  el.addEventListener('pointerleave', leave, { signal });
  el.addEventListener('wheel', wheel, { passive: false, signal });
  el.addEventListener('contextmenu', block, { signal });
  addEventListener('keydown', key, { signal });
  addEventListener('keyup', key, { signal });
  return () => ac.abort();
}
