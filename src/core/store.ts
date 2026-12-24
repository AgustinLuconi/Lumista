// Estado de la interfaz: paneles, avisos, diálogos y tareas en curso. El documento está en editor.ts.
import type { ReactNode } from 'react';
import { create } from 'zustand';

export interface Toast {
  id: number;
  text: string;
  kind: '' | 'ok' | 'err';
}

export interface DialogAction {
  label: string;
  primary?: boolean;
  onClick: (close: () => void) => void | Promise<void>;
}

export interface DialogState {
  id: number;
  title: string;
  body: ReactNode;
  actions: DialogAction[];
}

export interface BusyState {
  /** Si está, se muestra un botón para cancelar. */
  onCancel?: () => void;
  label: string;
  progress: number | null;
}

/** Paneles laterales. En el celular se abre uno por vez como hoja desde abajo. */
export type PanelId = 'layers' | 'props' | 'history';
/** Secciones del panel de propiedades (`props`) cuando se agrega algo a la foto. */
export type RetouchSection = 'styles' | 'adjust' | 'filters';

interface UIState {
  /** Hoja abierta en el celular (null = ninguna). */
  sheet: PanelId | null;
  /** Pestaña de abajo en la compu. */
  tab: PanelId;
  section: RetouchSection;
  /** Capa de ajuste o de texto elegida mientras se mira la galería en vez de sus controles. */
  browsing: string | null;
  /** Ocultar los paneles para ver solo la imagen. */
  clean: boolean;
  busy: BusyState | null;
  toasts: Toast[];
  dialog: DialogState | null;
}

export const useUI = create<UIState>(() => ({
  sheet: null,
  tab: 'layers',
  section: 'styles',
  browsing: null,
  clean: false,
  busy: null,
  toasts: [],
  dialog: null,
}));

/** Interfaz de celular: pantalla angosta, o muy baja (un celular acostado). Igual que phone: en los estilos. */
export const PHONE = '(max-width: 820px), (max-height: 500px)';
/** Compu con poca altura: los paneles van de a uno, en pestañas. */
export const SHORT = '(max-height: 720px)';
export const isPhone = (): boolean => window.matchMedia(PHONE).matches;

let toastSeq = 0;
let dialogSeq = 0;
let busySeq = 0;
let busyStack: (BusyState & { id: number })[] = [];

/** Muestra la tarea de espera más reciente (o ninguna). */
function showBusy(): void {
  const top = busyStack[busyStack.length - 1];
  useUI.setState({ busy: top ? { label: top.label, progress: top.progress, onCancel: top.onCancel } : null });
}

export const uiActions = {
  /** Muestra un panel. En la compu los paneles están siempre a la vista: solo cambia de pestaña. */
  openPanel(id: PanelId) {
    if (isPhone()) useUI.setState({ sheet: id });
    else if (id !== 'props' || window.matchMedia(SHORT).matches) useUI.setState({ tab: id });
  },
  toggleSheet(id: PanelId) {
    useUI.setState((s) => ({ sheet: s.sheet === id ? null : id }));
  },
  closeSheet() {
    useUI.setState({ sheet: null });
  },
  toast(text: string, kind: Toast['kind'] = '') {
    const id = ++toastSeq;
    useUI.setState((s) => ({
      // Una indicación nueva reemplaza a la anterior: apiladas taparían la foto.
      toasts: [...s.toasts.filter((t) => t.kind === 'err' && t.text !== text), { id, text, kind }],
    }));
    setTimeout(
      () => useUI.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
      kind === 'err' ? 6000 : 3200,
    );
  },
  /** Saca las indicaciones comunes (no los errores): al cambiar de herramienta ya no sirven. */
  clearHints() {
    useUI.setState((s) => (s.toasts.length ? { toasts: s.toasts.filter((t) => t.kind) } : {}));
  },
  /** Abre un diálogo. Devuelve una función para cerrarlo. */
  dialog(title: string, body: ReactNode, actions: DialogAction[] = []): () => void {
    const id = ++dialogSeq;
    useUI.setState({ dialog: { id, title, body, actions } });
    return () => useUI.setState((s) => (s.dialog?.id === id ? { dialog: null } : {}));
  },
  closeDialog() {
    useUI.setState({ dialog: null });
  },
  /** Pantalla de espera. Si dos tareas la piden a la vez, se cierra cuando terminan las dos. */
  busy(label = 'Procesando…', onCancel?: () => void) {
    const id = ++busySeq;
    busyStack.push({ id, label, progress: null, onCancel });
    showBusy();
    let finished = false;
    return {
      update(progress: number | null, text?: string) {
        const b = busyStack.find((x) => x.id === id);
        if (!b) return;
        if (text !== undefined) b.label = text;
        if (progress !== null) b.progress = progress;
        showBusy();
      },
      done() {
        if (finished) return;
        finished = true;
        busyStack = busyStack.filter((x) => x.id !== id);
        showBusy();
      },
    };
  },
};
