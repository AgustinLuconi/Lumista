// PROVISORIO: lo completa la pieza "Archivos".
import { useState } from 'react';
import { renderDoc } from '@/core/compose';
import { editor } from '@/core/editor';
import { uiActions } from '@/core/store';
import { canvasToBlob, createCanvas, ctx2d, safeFilename } from '@/core/util';
import { saveFile } from '@/files/save';
import { Button, Chips, DialogFooter } from '@/ui/kit';

type Format = 'png' | 'jpg' | 'webp';
function Export({ close }: { close: () => void }) {
  const [f, setF] = useState<Format>('jpg');
  const run = async () => {
    close();
    const busy = uiActions.busy('Exportando…');
    try {
      const c = renderDoc(editor.doc);
      let out = c;
      if (f === 'jpg') {
        out = createCanvas(c.width, c.height);
        const g = ctx2d(out);
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(c, 0, 0);
      }
      const blob = await canvasToBlob(out, f === 'jpg' ? 'image/jpeg' : `image/${f}`, 0.92);
      await saveFile(blob, `${safeFilename(editor.doc.name, 'lumista')}.${f}`);
    } finally {
      busy.done();
    }
  };
  return (
    <div className="grid gap-4">
      <Chips
        label="Formato"
        value={f}
        onChange={setF}
        options={[
          ['jpg', 'JPG'],
          ['png', 'PNG'],
          ['webp', 'WebP'],
        ]}
      />
      <DialogFooter>
        <Button primary onClick={() => void run()}>
          Descargar
        </Button>
      </DialogFooter>
    </div>
  );
}
export function openExport(): void {
  editor.settle();
  let close = () => {};
  close = uiActions.dialog('Exportar', <Export close={() => close()} />);
}
