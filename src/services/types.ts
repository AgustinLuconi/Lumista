// Capa de datos y servicios. La app solo habla con estas interfaces, nunca con IndexedDB, la IA o un
// servidor directamente. Hoy todo es local (en el navegador); para sumar un backend alcanza con escribir
// otra implementación y elegirla en src/services/index.ts.

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  width: number;
  height: number;
  /** Miniatura. */
  thumb: Blob | null;
}

/** Proyecto guardado: la descripción de las capas en JSON y cada imagen aparte. */
export interface StoredProject extends ProjectSummary {
  json: string;
  /** Clave de imagen → archivo PNG. Al guardar, solo hace falta mandar las nuevas. */
  images: Map<string, Blob>;
}

/** Lo guardado no es la versión sobre la que se estaba trabajando. */
export class ProjectConflict extends Error {
  override name = 'ProjectConflict';
  constructor(readonly reason: 'changed' | 'gone') {
    super(`proyecto ${reason}`);
  }
}

/** Dónde se guardan los proyectos. Local: IndexedDB. A futuro: base de datos en la nube con cuentas. */
export interface ProjectStore {
  list(): Promise<ProjectSummary[]>;
  load(id: string): Promise<StoredProject | null>;
  /**
   * `keep`: claves de imágenes que ya estaban guardadas y siguen en uso; el resto se borra.
   * `base`: el `updatedAt` de la versión sobre la que se trabajó (null = proyecto nuevo). Si lo guardado es otro
   * (se cambió o se borró desde otra pestaña), no se escribe nada y falla con ProjectConflict.
   */
  save(p: StoredProject, keep: ReadonlySet<string>, base?: number | null): Promise<void>;
  /** Cambia el nombre sin tocar `updatedAt`. */
  rename(id: string, name: string): Promise<void>;
  duplicate(id: string, newId: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface AIProgress {
  onProgress?: (fraction: number, label?: string) => void;
  /** Para cancelar: la promesa se rechaza con un AbortError. */
  signal?: AbortSignal;
}
export type ImageInput = HTMLCanvasElement | HTMLImageElement;

/** Procesamiento con IA. Local: modelos en Web Workers. A futuro: modelos más grandes en un servidor. */
export interface AIService {
  /** Máscara del sujeto (blanco = sujeto), del mismo tamaño que la imagen. */
  getMask(image: ImageInput, opts?: AIProgress): Promise<HTMLCanvasElement>;
  /** Rellena lo marcado en blanco en la máscara. */
  inpaint(
    image: HTMLCanvasElement,
    mask: HTMLCanvasElement,
    /** `onFallback`: no se pudo cargar el modelo y se usó un método más simple. */
    opts?: AIProgress & { onFallback?: () => void },
  ): Promise<HTMLCanvasElement>;
  /** true si el modelo de buscar el sujeto ya está cargado. */
  isSegmentationReady(): boolean;
  /** true si el modelo de borrar ya está cargado. */
  isInpaintReady(): boolean;
  /** Bytes que se descargan la primera vez que se borra algo. */
  readonly inpaintDownload: number;
}

export interface Services {
  readonly backend: string;
  readonly projects: ProjectStore;
  readonly ai: AIService;
}
