// PROVISORIO: lo completa la pieza "IA".
import { createBrushTool } from '../brush-tool';
import { BrushSliders } from '../options';
import type { ToolDef } from '../types';

export const tool: ToolDef = {
  id: 'erase-object',
  label: 'Borrar objeto',
  icon: 'magic',
  key: 'k',
  controller: createBrushTool({
    id: 'erase-object',
    label: 'Borrar objeto',
    allowMask: false,
    begin: () => null,
  }),
  Options: () => <BrushSliders id="erase-object" fields={['size']} />,
};
