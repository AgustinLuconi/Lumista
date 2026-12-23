// IA en el navegador: sujeto (U²-Net) y borrado de objetos, en Web Workers.
import { INPAINT_DOWNLOAD, inpaint, isInpaintReady } from '@/lib/ai/inpaint';
import { getMask, isModelReady } from '@/lib/ai/segment';
import type { AIService } from '../types';

export class BrowserAIService implements AIService {
  getMask = getMask;
  inpaint = inpaint;
  isSegmentationReady = isModelReady;
  isInpaintReady = isInpaintReady;
  readonly inpaintDownload = INPAINT_DOWNLOAD;
}
