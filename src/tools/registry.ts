// Lista de herramientas, en el orden de la barra.
import { tool as crop } from './crop';
import { tool as eraseObject } from './erase-object';
import { tool as fill } from './fill';
import { tool as move } from './move';
import { brush, eraser } from './paint';
import { clone, heal, light } from './retouch';
import { tool as select } from './select';
import { tool as text } from './text';
import type { ToolDef } from './types';
import { hand, picker } from './view';

export const TOOLS: ToolDef[] = [
  move,
  select,
  crop,
  brush,
  eraser,
  heal,
  clone,
  eraseObject,
  light,
  fill,
  text,
  hand,
];
/** Con las que no están en la barra. */
export const ALL_TOOLS: ToolDef[] = [...TOOLS, picker];
export const toolById = (id: string): ToolDef => ALL_TOOLS.find((t) => t.id === id) ?? move;
