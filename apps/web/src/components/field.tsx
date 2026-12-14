import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Label } from './ui/label';

/** Label, control, hint and inline error for one form field. The hint and error describe the control. */
export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  const note = error ?? hint;
  const noteId = `${id}-note`;
  const control =
    note && isValidElement(children)
      ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string; 'aria-invalid'?: boolean }>, { 'aria-describedby': noteId, ...(error ? { 'aria-invalid': true } : {}) })
      : children;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {control}
      {note ? (
        <p id={noteId} className={error ? 'text-xs font-medium text-destructive' : 'text-xs text-muted-foreground'}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** A labelled checkbox (native input, keyboard and screen-reader friendly). */
export function Checkbox({ id, label, checked, onChange, hint }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void; hint?: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <input id={id} type="checkbox" className="mt-0.5 size-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={hint ? `${id}-hint` : undefined} />
      <div className="space-y-0.5">
        <label htmlFor={id} className="text-sm font-medium leading-5">
          {label}
        </label>
        {hint ? (
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Related fields of a longer form under one heading. */
export function FieldGroup({ title, description, children, columns = 'sm:grid-cols-2' }: { title: string; description?: string; children: ReactNode; columns?: string }) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">{title}</legend>
      {description ? <p className="text-[0.8125rem] text-muted-foreground">{description}</p> : null}
      <div className={`grid gap-4 ${columns}`}>{children}</div>
    </fieldset>
  );
}
