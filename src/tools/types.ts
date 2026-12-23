import type { ComponentType } from 'react';
import type { IconName } from '@/ui/icons';

/** Evento del puntero ya traducido al documento. */
export interface ToolPoint {
  /** Documento (con decimales). */
  x: number;
  y: number;
  /** Pantalla, relativo al escenario. */
  sx: number;
  sy: number;
  /** 0..1; solo los lápices la informan, el resto manda 1. */
  pressure: number;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  touch: boolean;
}

/** Comportamiento en el lienzo. Los gestos de dos dedos (zoom) los maneja el escenario, que llama a cancel(). */
export interface ToolController {
  activate?(): void;
  /** Al cambiar de herramienta. Lo pendiente ya se cerró con editor.settle(). */
  deactivate?(): void;
  down?(p: ToolPoint): void;
  /** Mientras se arrastra. */
  move?(p: ToolPoint): void;
  up?(p: ToolPoint): void;
  /** Se cortó el gesto (entró un segundo dedo): volver atrás. */
  cancel?(): void;
  /** Mouse sin apretar; null al salir del lienzo. */
  hover?(p: ToolPoint | null): void;
  /** Dibujo sobre el lienzo, en píxeles CSS de la pantalla. */
  draw?(g: CanvasRenderingContext2D): void;
  /** Cursor CSS. 'none' cuando la herramienta dibuja el suyo. */
  cursor?(p: ToolPoint | null): string;
  /** Teclas propias. Devolver true si la usó. */
  key?(e: KeyboardEvent): boolean;
}

export interface ToolDef {
  id: string;
  label: string;
  icon: IconName;
  /** Letra del atajo. */
  key: string;
  controller: ToolController;
  /** Controles de la barra de opciones (en el celular, tira que se desliza). */
  Options: ComponentType;
}
