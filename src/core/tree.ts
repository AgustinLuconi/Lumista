// Operaciones puras sobre el árbol de capas (sin canvas: se prueban solas).
import type { Layer } from './types';

type Layers = readonly Layer[];

export function* walk(layers: Layers): Generator<Layer> {
  for (const l of layers) {
    yield l;
    if (l.type === 'group') yield* walk(l.children);
  }
}

export function find(layers: Layers, id: string | null): Layer | null {
  if (id) for (const l of walk(layers)) if (l.id === id) return l;
  return null;
}

/** Dónde está una capa: el grupo que la contiene (null = raíz) y su posición, de abajo hacia arriba. */
export function locate(
  layers: Layers,
  id: string,
  parent: string | null = null,
): { parent: string | null; index: number } | null {
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]!;
    if (l.id === id) return { parent, index: i };
    if (l.type === 'group') {
      const r = locate(l.children, id, l.id);
      if (r) return r;
    }
  }
  return null;
}

export function childrenOf(layers: Layers, parent: string | null): Layers {
  if (!parent) return layers;
  const g = find(layers, parent);
  return g?.type === 'group' ? g.children : [];
}

/** Reemplaza una capa (null = la saca). Conserva las referencias de lo que no cambia. */
export function replace(layers: Layers, id: string, fn: (l: Layer) => Layer | null): Layers {
  let changed = false;
  const out: Layer[] = [];
  for (const l of layers) {
    let n: Layer | null = l;
    if (l.id === id) n = fn(l);
    else if (l.type === 'group') {
      const c = replace(l.children, id, fn);
      if (c !== l.children) n = { ...l, children: c };
    }
    if (n !== l) changed = true;
    if (n) out.push(n);
  }
  return changed ? out : layers;
}

export const remove = (layers: Layers, id: string): Layers => replace(layers, id, () => null);

export function insert(layers: Layers, items: Layers, parent: string | null, index: number): Layers {
  if (!parent) return [...layers.slice(0, index), ...items, ...layers.slice(index)];
  return replace(layers, parent, (g) =>
    g.type === 'group'
      ? { ...g, children: [...g.children.slice(0, index), ...items, ...g.children.slice(index)] }
      : g,
  );
}

/** Mueve una capa. `index` es la posición en el destino contando la capa todavía en su lugar. */
export function move(layers: Layers, id: string, parent: string | null, index: number): Layers {
  const l = find(layers, id);
  const from = locate(layers, id);
  if (!l || !from) return layers;
  // Un grupo no puede entrar en sí mismo ni en uno de sus hijos.
  if (parent && (parent === id || (l.type === 'group' && find(l.children, parent)))) return layers;
  const to = from.parent === parent && from.index < index ? index - 1 : index;
  if (from.parent === parent && from.index === to) return layers;
  return insert(remove(layers, id), [l], parent, to);
}

/** Lista para mostrar: de arriba hacia abajo, con la profundidad. Los grupos cerrados no muestran sus hijos. */
export function flatten(layers: Layers, depth = 0, parent: string | null = null): FlatRow[] {
  const out: FlatRow[] = [];
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i]!;
    out.push({ layer, depth, parent, index: i });
    if (layer.type === 'group' && layer.open) out.push(...flatten(layer.children, depth + 1, layer.id));
  }
  return out;
}
export interface FlatRow {
  layer: Layer;
  depth: number;
  parent: string | null;
  index: number;
}

/** Nombre nuevo sin repetir: "Capa 1", "Capa 2"… */
export function nextName(layers: Layers, base: string): string {
  let max = 0;
  for (const l of walk(layers)) {
    const m = l.name.startsWith(base + ' ') ? Number(l.name.slice(base.length + 1)) : NaN;
    if (Number.isInteger(m)) max = Math.max(max, m);
  }
  return `${base} ${max + 1}`;
}
