import { useCallback, useEffect, useState } from 'react';
import { assetUrl } from '@/core/assets';
import { uiActions } from '@/core/store';
import { uid } from '@/core/util';
import { openProject } from '@/files/autosave';
import { chooseFiles } from '@/files/open';
import { userMessage } from '@/lib/ai/errors';
import { services, type ProjectSummary } from '@/services';
import { cx } from '@/ui/cx';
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
    <li className="overflow-hidden rounded-2xl bg-panel">
      <button
        type="button"
        onClick={() => void open()}
        aria-label={`Abrir ${p.name}`}
        className="checker block aspect-[3/2] w-full hover:brightness-110"
      >
        {url && <img src={url} alt="" className="size-full object-contain" />}
      </button>
      <div className="flex items-center pl-3">
        <span className="flex-1 overflow-hidden py-2">
          <b className="block truncate text-[14px] font-semibold">{p.name}</b>
          <span className="text-xs text-muted">
            {ago(p.updatedAt)} · {p.width} × {p.height}
          </span>
        </span>
        <IconButton icon="more" label={`Opciones de ${p.name}`} onClick={menu} className="size-11" />
      </div>
    </li>
  );
}

/** Antes y después que se arrastra: muestra para qué sirve la app apenas se abre. */
function BeforeAfter() {
  const [v, setV] = useState(46);
  const at = `calc(26px + (100% - 52px) * ${v / 100})`;
  const src = assetUrl('inicio.webp');
  const tag = 'absolute top-3.5 rounded-lg bg-[rgb(15_15_15/.82)] px-3 py-1.5 text-[13px] font-semibold';
  return (
    <div className="relative min-h-[240px] overflow-hidden phone:portrait:-order-1 phone:landscape:h-[calc(100dvh-76px)] wide:min-h-[460px]">
      <img src={src} alt="" className="absolute inset-0 size-full object-cover" />
      <img
        src={src}
        alt=""
        className="absolute inset-0 size-full object-cover [filter:brightness(1.16)_contrast(1.14)_saturate(1.45)]"
        style={{ clipPath: `inset(0 0 0 ${at})` }}
      />
      <span className={cx(tag, 'left-3.5')}>Original</span>
      <span className={cx(tag, 'right-3.5')}>Editada</span>
      <i
        aria-hidden
        className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-white shadow-[0_0_10px_rgba(0,0,0,.4)]"
        style={{ left: at }}
      />
      <input
        type="range"
        aria-label="Comparar la foto original con la editada"
        value={v}
        onChange={(e) => setV(Number(e.target.value))}
        className="range range-bare range-compare absolute inset-0 size-full cursor-ew-resize touch-pan-y"
      />
    </div>
  );
}

/** Pantalla de inicio: abrir, crear y seguir con lo guardado. */
export function Home() {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const reload = useCallback(() => {
    services.projects.list().then(setList, () => setList([]));
  }, []);
  useEffect(reload, [reload]);
  const second =
    'min-h-12 flex-auto rounded-xl bg-panel2 px-4 text-[14px] font-semibold hover:brightness-125';
  return (
    <main className="overflow-y-auto [grid-area:stage]" data-home>
      <div className="mx-auto max-w-[1600px] px-4 pb-8 phone:px-0">
        <section className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] overflow-hidden rounded-3xl bg-panel phone:rounded-none phone:portrait:grid-cols-1 phone:portrait:bg-transparent">
          <div className="grid content-center gap-6 p-11 phone:gap-4 phone:px-4 phone:py-5 max-lg:p-7">
            <h1 className="m-0 font-display text-[clamp(36px,4.2vw,64px)] leading-none font-bold tracking-tight text-balance phone:text-[34px] phone:landscape:text-[26px]">
              Editá tus fotos sin pagar ni subirlas
            </h1>
            <div className="flex max-w-[420px] flex-wrap gap-2.5 phone:max-w-none">
              <button
                type="button"
                onClick={() => chooseFiles({ asNew: true, kind: 'photo' })}
                className="min-h-14 w-full rounded-xl bg-accent px-6 text-[17px] font-bold text-on-accent hover:brightness-110 phone:landscape:min-h-12"
              >
                Abrir una foto
              </button>
              <button type="button" onClick={openNew} className={second}>
                Imagen nueva
              </button>
              <button
                type="button"
                onClick={() => chooseFiles({ asNew: true, kind: 'any' })}
                className={second}
              >
                Abrir un PSD o proyecto
              </button>
            </div>
            <p className="m-0 text-muted">
              <span className="phone:hidden">También podés arrastrar o pegar una imagen acá. </span>
              Se guarda sola en este equipo mientras la editás.
            </p>
          </div>
          <BeforeAfter />
        </section>
        {list && list.length > 0 && (
          <div className="phone:px-4">
            <h2 className="mt-7 mb-3.5 font-display text-[22px] font-semibold phone:mt-3">
              Seguí donde quedaste
            </h2>
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5 p-0 phone:grid-cols-2 phone:gap-2.5">
              {list.map((p) => (
                <Card key={p.id} p={p} reload={reload} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </main>
  );
}
