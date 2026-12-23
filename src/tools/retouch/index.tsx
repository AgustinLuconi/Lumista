// PROVISORIO: lo completa la pieza "Retoque".
import { createBrushTool } from '../brush-tool';
import { BrushSliders } from '../options';
import type { BrushId } from '../state';
import type { ToolDef } from '../types';
import type { IconName } from '@/ui/icons';

const stub = (id: BrushId, label: string, icon: IconName, key: string): ToolDef => ({
  id,
  label,
  icon,
  key,
  controller: createBrushTool({ id, label, begin: () => null }),
  Options: () => <BrushSliders id={id} />,
});
export const heal = stub('heal', 'Corrector', 'heal', 'j');
export const clone = stub('clone', 'Clonar', 'stamp', 's');
export const light = stub('light', 'Luz', 'sun', 'o');
