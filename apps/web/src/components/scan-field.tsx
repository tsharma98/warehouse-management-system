import type { KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import { CameraScanButton } from './camera-scanner';
import { Field } from './field';
import { Icon } from './icons';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';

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

/** Height and type size of controls used standing up, one-handed, at arm's length. */
const TOUCH = 'h-13 text-lg sm:h-13 sm:text-lg';

/**
 * A code to scan or type. `expected` shows a tick once the entry equals the expected code; it is
 * only a convenience, and the server still resolves and compares every scan (AT-17).
 *
 * Three ways in: typing, a hardware scanner (keyboard wedge, ends with Enter) and the camera button
 * (UX-01). A camera scan only replaces this field's text; nothing is submitted.
 */
export function ScanField({ id, label, value, onChange, error, hint, autoFocus, expected, required, 'aria-label': ariaLabel }: { id: string; label: string; value: string; onChange: (value: string) => void; error?: string; hint?: string; autoFocus?: boolean; expected?: string; required?: boolean; 'aria-label'?: string }) {
  const matches = expected !== undefined && value.trim().toUpperCase() === expected.toUpperCase();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className="space-y-1.5">
      <Label id={`${id}-label`} htmlFor={id}>
        {label}
      </Label>
      <div className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <Icon name="scan" className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={id}
          value={value}
          autoFocus={autoFocus}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="next"
          required={required}
          aria-label={ariaLabel}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={note ? noteId : undefined}
          className={cn(TOUCH, 'px-10 font-mono')}
        />
        {matches ? <Icon name="checkCircle" className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-emerald-600" /> : null}
      </div>
      <CameraScanButton label={label} describedBy={`${id}-label`} fieldId={id} onDetected={onChange} />
      </div>
      {note ? (
        <p id={noteId} className={error ? 'text-sm font-medium text-destructive' : 'text-sm text-muted-foreground'}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** A counted quantity. `stepper` adds large − and + buttons for work done without a keyboard. */
export function QuantityField({ id, label, value, onChange, error, hint, stepper = false, max }: { id: string; label: string; value: string; onChange: (value: string) => void; error?: string; hint?: string; stepper?: boolean; max?: number }) {
  const input = <Input id={id} value={value} inputMode="numeric" enterKeyHint="next" autoComplete="off" onChange={(e) => onChange(e.target.value)} aria-invalid={Boolean(error)} className={cn(TOUCH, 'tabular-nums', stepper && 'text-center font-semibold')} />;
  if (!stepper) {
    return (
      <Field id={id} label={label} error={error} hint={hint}>
        {input}
      </Field>
    );
  }
  const current = /^\d{1,9}$/.test(value.trim()) ? Number(value.trim()) : 0;
  const step = (by: number) => onChange(String(Math.max(0, max === undefined ? current + by : Math.min(max, current + by))));
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="grid grid-cols-[3.25rem_1fr_3.25rem] gap-2">
        <Button type="button" variant="outline" className="h-13 px-0 sm:h-13 sm:px-0" aria-label="One less" disabled={current <= 0} onClick={() => step(-1)}>
          <Icon name="minus" className="size-5" />
        </Button>
        {input}
        <Button type="button" variant="outline" className="h-13 px-0 sm:h-13 sm:px-0" aria-label="One more" disabled={max !== undefined && current >= max} onClick={() => step(1)}>
          <Icon name="plus" className="size-5" />
        </Button>
      </div>
      {error || hint ? <p className={error ? 'text-sm font-medium text-destructive' : 'text-sm text-muted-foreground'}>{error ?? hint}</p> : null}
    </div>
  );
}
