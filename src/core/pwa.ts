// App instalable: registra el service worker y guarda el aviso de instalación del navegador.
import { create } from 'zustand';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const useInstall = create<{ prompt: BeforeInstallPromptEvent | null; installed: boolean }>(() => ({
  prompt: null,
  installed: false,
}));

export function initPWA(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    useInstall.setState({ prompt: e as BeforeInstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => useInstall.setState({ prompt: null, installed: true }));
  // Dentro de un iframe (por ejemplo en Claude) no se registra: el service worker no está permitido ahí.
  const enabled = import.meta.env.PROD && import.meta.env.VITE_NO_SERVICE_WORKER !== '1';
  if (enabled && 'serviceWorker' in navigator && window.top === window.self) {
    import('virtual:pwa-register')
      .then(({ registerSW }) => registerSW({ immediate: true }))
      .catch((e: unknown) => console.warn('No se pudo registrar el service worker', e));
  }
}

export async function promptInstall(): Promise<boolean> {
  const p = useInstall.getState().prompt;
  if (!p) return false;
  await p.prompt();
  const { outcome } = await p.userChoice;
  useInstall.setState({ prompt: null });
  return outcome === 'accepted';
}
