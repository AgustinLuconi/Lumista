import { promptInstall, useInstall } from '@/core/pwa';
import { Button } from '@/ui/kit';

/** Aparece solo cuando el navegador ofrece instalar la app. */
export function InstallButton() {
  const prompt = useInstall((s) => s.prompt);
  if (!prompt) return null;
  return (
    <Button ghost icon="download" title="Instalar Lumista como app" onClick={() => void promptInstall()}>
      <span className="phone:hidden">Instalar</span>
    </Button>
  );
}
