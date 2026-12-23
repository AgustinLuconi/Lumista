import { useCallback, useEffect, useState } from 'react';
import { assetUrl } from '@/core/assets';
import { uiActions } from '@/core/store';
import { uid } from '@/core/util';
import { openProject } from '@/files/autosave';
import { chooseFiles } from '@/files/open';
import { userMessage } from '@/lib/ai/errors';
import { services, type ProjectSummary } from '@/services';
import { Icon, type IconName } from '@/ui/icons';
import { Button, DialogFooter, IconButton } from '@/ui/kit';
import { openNew } from './dialogs/NewDialog';

const ago = (t: number): string => {
  const f = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const min = Math.round((t - Date.now()) / 60000);
  if (min > -60) return min === 0 ? 'recién' : f.format(min, 'minute');
  if (min > -1440) return f.format(Math.round(min / 60), 'hour');
  return f.format(Math.round(min / 1440), 'day');
};

function Rename({ p, done }: { p: ProjectSummary; done: (name: string | null) => void }) {
  const [name, setName] = useState(p.name);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        done(name.trim() || p.name);
      }}
    >
      <input
        aria-label="Nombre del proyecto"
        value={name}
        maxLength={120}
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
        className="h-11 w-full rounded-lg border border-line bg-panel2 px-3 text-base"
      />
      <DialogFooter>
        <Button onClick={() => done(null)}>Cancelar</Button>
        <Button primary submit>
          Cambiar nombre
        </Button>
      </DialogFooter>
    </form>
  );
}

function CardMenu({ items }: { items: readonly (readonly [IconName, string, () => void])[] }) {
  return (
    <div className="grid gap-0.5">
      {items.map(([icon, label, fn]) => (
        <button
          key={label}
          type="button"
          onClick={fn}
          className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-left text-[15px] hover:bg-panel2"
        >
          <Icon name={icon} />
          {label}
        </button>
      ))}
    </div>
  );
}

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
      if ((await openProject(p.id)) === false) uiActions.toast('Ese proyecto ya no está', 'err');
    } catch (e) {
      console.error(e);
      uiActions.toast(userMessage(e, 'No se pudo abrir el proyecto'), 'err');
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
            await change(() => services.projects.remove(p.id));
          },
        },
      ],
    );
  /** Cambia algo de lo guardado y actualiza la lista. */
  const change = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      console.error(e);
      uiActions.toast(
        (e as { name?: string }).name === 'QuotaExceededError'
          ? 'No queda lugar en este navegador. Eliminá algún proyecto viejo.'
          : 'No se pudo hacer el cambio',
        'err',
      );
    }
    reload();
  };
  const rename = () => {
    let close = () => {};
    close = uiActions.dialog(
      'Cambiar nombre',
      <Rename
        p={p}
        done={(name) => {
          close();
          if (name && name !== p.name) void change(() => services.projects.rename(p.id, name));
        }}
      />,
    );
  };
  const menu = () =>
    uiActions.dialog(
      p.name,
      <CardMenu
        items={[
          ['edit', 'Cambiar nombre', rename],
          [
            'duplicate',
            'Duplicar',
            () => {
              uiActions.closeDialog();
              void change(() => services.projects.duplicate(p.id, uid('d'), `${p.name} (copia)`));
            },
          ],
          ['trash', 'Eliminar', remove],
        ]}
      />,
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
        <IconButton icon="more" label={`Opciones de ${p.name}`} onClick={menu} className="size-11" />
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
          <img src={assetUrl('logo.svg')} alt="" className="size-28 flex-none drop-shadow-xl max-md:hidden" />
          <div className="grid gap-4">
            <h1 className="m-0 font-display text-[34px] leading-[1.05] font-bold max-md:text-[24px]">
              Editá tus fotos sin pagar ni subirlas
            </h1>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => chooseFiles({ asNew: true, kind: 'photo' })}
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
              <button
                type="button"
                onClick={() => chooseFiles({ asNew: true, kind: 'any' })}
                className="min-h-12 rounded-xl px-4 text-[15px] font-semibold hover:bg-white/15 max-md:px-1"
              >
                Abrir un PSD o proyecto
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
          <div className="mt-8 text-[14px] text-muted">
            <p className="m-0">
              También podés arrastrar o pegar una imagen acá. Se guarda sola en este equipo mientras la
              editás.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
