import type { KeyboardEvent } from 'react';
import { Field } from './field';
import { Input } from './ui/input';

/** Enter in a scan field moves to the next field (scanners send Enter); the last one submits. */
export function advanceOnEnter(event: KeyboardEvent<HTMLFormElement>) {
  if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
  const fields = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('input:not([type=hidden]):not([disabled])'));
  const index = fields.indexOf(event.target);
  if (index >= 0 && index < fields.length - 1) {
    event.preventDefault();
    fields[index + 1]!.focus();
  }
}

export function ScanField({ id, label, value, onChange, error, hint, autoFocus }: { id: string; label: string; value: string; onChange: (value: string) => void; error?: string; hint?: string; autoFocus?: boolean }) {
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      <Input
        id={id}
        value={value}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        enterKeyHint="next"
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={Boolean(error)}
      />
    </Field>
  );
}

export function QuantityField({ id, label, value, onChange, error }: { id: string; label: string; value: string; onChange: (value: string) => void; error?: string }) {
  return (
    <Field id={id} label={label} error={error}>
      <Input id={id} value={value} inputMode="numeric" enterKeyHint="next" onChange={(e) => onChange(e.target.value)} aria-invalid={Boolean(error)} />
    </Field>
  );
}
