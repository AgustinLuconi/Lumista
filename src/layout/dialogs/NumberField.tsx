import { useState } from 'react';
import { Field } from '@/ui/kit';

/** Número entero que se puede borrar y volver a escribir sin que salte a 0. */
export function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Field label={label}>
      <input
        inputMode="numeric"
        value={draft ?? String(value)}
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, '').slice(0, 5);
          setDraft(t);
          if (Number(t) > 0) onChange(Number(t));
        }}
        onBlur={() => setDraft(null)}
        className="h-11 w-full rounded-lg border border-line bg-panel2 px-3 text-base"
      />
    </Field>
  );
}
