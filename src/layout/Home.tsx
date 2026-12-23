import { useCallback, useEffect, useState } from 'react';
import { assetUrl } from '@/core/assets';
import { uiActions } from '@/core/store';
import { openProject } from '@/files/autosave';
import { chooseFiles } from '@/files/open';
import { services, type ProjectSummary } from '@/services';
import { Button, IconButton } from '@/ui/kit';
import { openNew } from './dialogs/NewDialog';

const ago = (t: number): string => {
  const f = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const min = Math.round((t - Date.now()) / 60000);
  if (min > -60) return min === 0 ? 'recién' : f.format(min, 'minute');
  if (min > -1440) return f.format(Math.round(min / 60), 'hour');
  return f.format(Math.round(min / 1440), 'day');
};

function Card({ p, reload }: { p: ProjectSummary; reload: () => void }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!p.thumb) return;
    const u = URL.createObjectURL(p.thumb);
    // La dirección se crea y se libera junto con la tarjeta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [p.thumb]);
  const open = async () => {
    const busy = uiActions.busy('Abriendo proyecto…');
    try {
      if (!(await openProject(p.id))) uiActions.toast('Ese proyecto ya no está', 'err');
    } catch (e) {
      console.error(e);
      uiActions.toast('No se pudo abrir el proyecto', 'err');
    } finally {
      busy.done();
    }
  };
  const remove = () =>
    uiActions.dialog(
      'Eliminar proyecto',
      <p className="m-0">
        Se elimina <b>{p.name}</b> de este equipo. No se puede deshacer.
      </p>,
      [
        { label: 'Cancelar', onClick: (c) => c() },
        {
          label: 'Eliminar',
          primary: true,
          onClick: async (c) => {
            c();
            await services.projects.remove(p.id);
            reload();
          },
        },
      ],
    );
  return (
    <li className="overflow-hidden rounded-xl border border-line bg-panel">
      <button
        type="button"
        onClick={() => void open()}
        aria-label={`Abrir ${p.name}`}
        className="checker block aspect-[4/3] w-full"
      >
        {url && <img src={url} alt="" className="size-full object-contain" />}
      </button>
      <div className="flex items-center pl-3">
        <span className="flex-1 overflow-hidden py-2">
          <b className="block truncate text-[13.5px]">{p.name}</b>
          <span className="text-xs text-muted">
            {ago(p.updatedAt)} · {p.width} × {p.height}
          </span>
        </span>
        <IconButton icon="trash" label={`Eliminar ${p.name}`} onClick={remove} />
      </div>
    </li>
  );
}

/** Pantalla de inicio: abrir, crear y seguir con lo guardado. */
export function Home() {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const reload = useCallback(() => {
    services.projects.list().then(setList, () => setList([]));
  }, []);
  useEffect(reload, [reload]);
  return (
    <main className="overflow-y-auto bg-[#0b0d10] [grid-area:stage]" data-home>
      <div className="mx-auto max-w-5xl px-5 py-10 max-md:py-6">
        <section className="flex items-center gap-8 rounded-2xl bg-[linear-gradient(120deg,#2b5cff,#1f9bff_55%,#22e0c8)] p-8 text-white max-md:gap-4 max-md:p-5">
          <img src={assetUrl('logo.svg')} alt="" className="size-28 drop-shadow-xl max-md:size-16" />
          <div className="grid gap-4">
            <h1 className="m-0 font-display text-[34px] leading-[1.05] font-bold max-md:text-[24px]">
              Editá tus fotos sin pagar ni subirlas
            </h1>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => chooseFiles({ asNew: true })}
                className="min-h-12 rounded-xl bg-white px-6 text-[15px] font-bold text-[#0d2a66] hover:bg-white/90"
              >
                Abrir una foto
              </button>
              <button
                type="button"
                onClick={openNew}
                className="min-h-12 rounded-xl border border-white/70 px-5 text-[15px] font-semibold hover:bg-white/15"
              >
                Imagen nueva
              </button>
            </div>
          </div>
        </section>
        {list && list.length > 0 && (
          <>
            <h2 className="mt-8 mb-3 font-display text-lg font-bold">Seguí donde quedaste</h2>
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 p-0 max-md:grid-cols-2">
              {list.map((p) => (
                <Card key={p.id} p={p} reload={reload} />
              ))}
            </ul>
          </>
        )}
        {list?.length === 0 && (
          <div className="mt-8 grid gap-3 text-[14px] text-muted">
            <p className="m-0">
              También podés arrastrar o pegar una imagen acá. Se guarda sola en este equipo mientras la
              editás.
            </p>
            <div>
              <Button ghost icon="folder" onClick={() => chooseFiles({ asNew: true })}>
                Abrir un PSD o un proyecto de Lumista
              </Button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
