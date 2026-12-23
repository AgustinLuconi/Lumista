import { useEffect, useRef } from 'react';
import { uiActions, useUI } from '@/core/store';
import { Button, IconButton } from '@/ui/kit';

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-6 left-1/2 z-50 grid w-max max-w-[calc(100vw-24px)] -translate-x-1/2 gap-2 phone:top-16 phone:bottom-auto"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`animate-pop rounded-[10px] border bg-[#2a2a31] px-4 py-2.5 font-medium shadow-[0_6px_24px_rgba(0,0,0,.4)] ${t.kind === 'err' ? 'border-err' : t.kind === 'ok' ? 'border-ok' : 'border-line'}`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function BusyOverlay() {
  const busy = useUI((s) => s.busy);
  if (!busy) return null;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-[rgba(10,10,12,.6)]" data-busy>
      <div className="min-w-[260px] rounded-[14px] border border-line bg-panel px-5.5 py-5 text-center">
        <div className="mx-auto size-7 animate-spin rounded-full border-[3px] border-panel2 border-t-accent" />
        <p className="my-3">{busy.label}</p>
        <div className="h-1.5 overflow-hidden rounded-full bg-panel2">
          <i
            className="block h-full bg-accent transition-[width]"
            style={{ width: `${Math.round((busy.progress ?? 0) * 100)}%` }}
          />
        </div>
        {busy.onCancel && (
          <Button className="mt-4 min-h-11" onClick={busy.onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </div>
  );
}

export function DialogHost() {
  const dialog = useUI((s) => s.dialog);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (dialog && !d.open) d.showModal();
    if (!dialog && d.open) d.close();
  }, [dialog]);
  return (
    <dialog
      ref={ref}
      // El aviso de cierre llega un momento después: si ya se abrió otro diálogo, no es para ese.
      onClose={() => !ref.current?.open && uiActions.closeDialog()}
      className="m-auto max-h-[calc(100dvh-16px)] flex-col open:flex w-[min(560px,calc(100vw-24px))] rounded-2xl border border-line bg-panel p-0 text-ink backdrop:bg-black/60"
    >
      {dialog && (
        <>
          <div className="flex flex-none items-center justify-between px-4.5 pt-4 pb-1.5">
            <h2 className="m-0 font-display text-[19px] font-bold">{dialog.title}</h2>
            <IconButton icon="close" label="Cerrar" onClick={() => uiActions.closeDialog()} />
          </div>
          <div className="min-h-0 overflow-auto px-4.5 pt-2 pb-4.5">{dialog.body}</div>
          {dialog.actions.length > 0 && (
            <div className="flex flex-none justify-end gap-2 border-t border-line px-4.5 pt-3 pb-4">
              {dialog.actions.map((a) => (
                <Button
                  key={a.label}
                  primary={a.primary}
                  onClick={() => void a.onClick(() => uiActions.closeDialog())}
                >
                  {a.label}
                </Button>
              ))}
            </div>
          )}
        </>
      )}
    </dialog>
  );
}
