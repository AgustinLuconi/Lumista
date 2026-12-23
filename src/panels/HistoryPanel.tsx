import { editor, useEditor } from '@/core/editor';
import { cx } from '@/ui/cx';

export function HistoryPanel() {
  useEditor((s) => [s.rev, s.canUndo, s.canRedo, s.sel, s.doc].length);
  useEditor((s) => s.rev);
  useEditor((s) => s.sel);
  useEditor((s) => s.doc);
  const { labels, position } = editor.history;
  const go = (n: number) => {
    editor.settle();
    while (editor.history.position > n) editor.undo();
    while (editor.history.position < n) editor.redo();
  };
  return (
    <ol className="m-0 h-full list-none overflow-y-auto p-1.5" data-panel="history" aria-label="Historial">
      {['Al abrir', ...labels].map((t, i) => (
        <li key={i}>
          <button
            type="button"
            aria-current={i === position}
            onClick={() => go(i)}
            className={cx(
              'min-h-10 w-full rounded-lg px-3 text-left text-[13.5px] hover:bg-panel2',
              i === position && 'bg-accent-soft font-semibold',
              i > position && 'text-dim',
            )}
          >
            {t}
          </button>
        </li>
      ))}
    </ol>
  );
}
