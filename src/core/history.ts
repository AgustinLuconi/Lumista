// Historial. Cada paso guarda el estado antes y después (referencias, no copias) y, si se pintó, los píxeles
// de los mosaicos tocados. Se deshace en orden, así que los píxeles siempre coinciden con el estado.
export interface Step<S> {
  label: string;
  before: S;
  after: S;
  /** Restaura los píxeles pintados. */
  pixels?: { undo(): void; redo(): void };
  bytes: number;
}

export class History<S> {
  private steps: Step<S>[] = [];
  /** Cantidad de pasos aplicados. */
  private pos = 0;
  constructor(
    public maxBytes = 400e6,
    public maxSteps = 100,
  ) {}

  push(s: Step<S>): void {
    this.steps.length = this.pos;
    this.steps.push(s);
    this.pos++;
    let bytes = this.steps.reduce((a, b) => a + b.bytes, 0);
    // Siempre queda al menos el último paso, aunque sea enorme.
    while (this.steps.length > 1 && (this.steps.length > this.maxSteps || bytes > this.maxBytes)) {
      bytes -= this.steps.shift()!.bytes;
      this.pos--;
    }
  }

  undo(): S | null {
    const s = this.steps[this.pos - 1];
    if (!s) return null;
    s.pixels?.undo();
    this.pos--;
    return s.before;
  }

  redo(): S | null {
    const s = this.steps[this.pos];
    if (!s) return null;
    s.pixels?.redo();
    this.pos++;
    return s.after;
  }

  clear(): void {
    this.steps = [];
    this.pos = 0;
  }

  get canUndo(): boolean {
    return this.pos > 0;
  }
  get canRedo(): boolean {
    return this.pos < this.steps.length;
  }
  get position(): number {
    return this.pos;
  }
  get labels(): string[] {
    return this.steps.map((s) => s.label);
  }
  get last(): Step<S> | undefined {
    return this.steps[this.pos - 1];
  }
}
