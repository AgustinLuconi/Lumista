// Punto único para elegir la implementación de los servicios.
import { BrowserAIService } from './local/ai';
import { IndexedDBProjectStore } from './local/projects';
import type { Services } from './types';

export const services: Services = {
  backend: 'local',
  projects: new IndexedDBProjectStore(),
  ai: new BrowserAIService(),
};

export type * from './types';
