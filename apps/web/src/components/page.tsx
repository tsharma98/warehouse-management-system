import type { ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { Button } from './ui/button';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="max-w-3xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** Someone else saved a newer version of the record being edited (409 STALE_VERSION). */
export const isStale = (error: unknown): boolean => error instanceof ApiError && error.code === 'STALE_VERSION';

/**
 * A failed read or command, with the server's message (never internals). `onRetry` repeats a read;
 * for a stale edit it reloads the record. A failed command is retried by submitting again, which
 * reuses its Idempotency-Key while the request is unchanged.
 */
export function ErrorMessage({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Something went wrong.';
  const stale = isStale(error);
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      <span>{stale ? `${message} Reload to see the latest version, then apply your change again.` : message}</span>
      {onRetry ? (
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          {stale ? 'Reload' : 'Try again'}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Shown while editing when a background refresh found a newer saved version. The form keeps the
 * user's input and its original version, so saving is refused (STALE_VERSION) until they reload.
 */
export function NewerVersionNotice({ what, onReload }: { what: string; onReload: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-500/50 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <span>Someone saved a newer version of this {what} while you were editing. Reload to see it; your unsaved changes will be discarded.</span>
      <Button type="button" size="sm" variant="outline" onClick={onReload}>
        Reload
      </Button>
    </div>
  );
}

export function Loading() {
  return (
    <p role="status" className="text-sm text-muted-foreground">
      Loading…
    </p>
  );
}

export function Pager({ limit, offset, total, onChange }: { limit: number; offset: number; total: number; onChange: (offset: number) => void }) {
  if (total <= limit) return <p className="text-xs text-muted-foreground">{total} {total === 1 ? 'row' : 'rows'}</p>;
  const last = Math.min(offset + limit, total);
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-muted-foreground">
        {offset + 1}–{last} of {total}
      </span>
      <Button type="button" size="sm" variant="outline" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
        Previous
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={last >= total} onClick={() => onChange(offset + limit)}>
        Next
      </Button>
    </div>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'good' | 'warn' | 'bad'; children: ReactNode }) {
  const tones = {
    neutral: 'bg-secondary text-secondary-foreground',
    good: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
    warn: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    bad: 'bg-red-50 text-red-800 ring-red-600/20',
  } as const;
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ring-transparent ${tones[tone]}`}>{children}</span>;
}
