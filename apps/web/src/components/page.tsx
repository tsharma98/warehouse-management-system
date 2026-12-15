import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icons';
import { BADGE_TONES, MARK_TONES, PANEL_TONES, type Tone } from './tone';
import { Button } from './ui/button';

/** Title row of a page: optional way back, title with its status, one-line context and the page's actions. */
export function PageHeader({ title, description, status, actions, back }: { title: string; description?: ReactNode; status?: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <div className="space-y-2">
      {back ? (
        <Link to={back.to} className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Icon name="arrowLeft" className="size-3.5" />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {status}
          </div>
          {description ? <p className="max-w-3xl text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

/** A titled surface. The title names the section for assistive technology too. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  flush = false,
  label,
  id,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** The content (a table) reaches the panel's edges. */
  flush?: boolean;
  label?: string;
  id?: string;
}) {
  return (
    <section id={id} aria-label={label ?? title} className={cn('min-w-0 scroll-mt-28 rounded-lg border bg-card shadow-[0_1px_2px_rgb(16_24_40/0.05)]', className)}>
      <div className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-3.5', flush ? 'border-b pb-3' : 'pb-1')}>
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
          {description ? <p className="max-w-3xl text-[0.8125rem] leading-5 text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <div className={flush ? undefined : 'px-4 pb-4 pt-2'}>{children}</div>
    </section>
  );
}

/** Row of filters above a list. */
export function Toolbar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="search" aria-label={label} className="flex flex-wrap items-center gap-2 *:w-full sm:*:w-auto">
      {children}
    </div>
  );
}

const TONE_ICONS: Record<Tone, IconName> = { neutral: 'info', info: 'info', good: 'checkCircle', warn: 'alert', bad: 'stop' };

/** A message with a fixed meaning per tone. `alert` interrupts; `status` is announced politely. */
export function Notice({ tone = 'neutral', title, role, children, actions, className }: { tone?: Tone; title?: ReactNode; role?: 'status' | 'alert'; children?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div role={role} className={cn('flex gap-2.5 rounded-lg border px-3.5 py-3 text-sm', PANEL_TONES[tone], className)}>
      <Icon name={TONE_ICONS[tone]} className={cn('mt-0.5 size-4.5', MARK_TONES[tone])} />
      <div className="min-w-0 flex-1 space-y-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children}
        {actions ? <div className="flex flex-wrap gap-2 pt-1.5">{actions}</div> : null}
      </div>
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
    <Notice
      tone="bad"
      role="alert"
      actions={
        onRetry ? (
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            {stale ? 'Reload' : 'Try again'}
          </Button>
        ) : null
      }
    >
      <p>{stale ? `${message} Reload to see the latest version, then apply your change again.` : message}</p>
    </Notice>
  );
}

/**
 * Shown while editing when a background refresh found a newer saved version. The form keeps the
 * user's input and its original version, so saving is refused (STALE_VERSION) until they reload.
 */
export function NewerVersionNotice({ what, onReload }: { what: string; onReload: () => void }) {
  return (
    <Notice
      tone="warn"
      role="status"
      actions={
        <Button type="button" size="sm" variant="outline" onClick={onReload}>
          Reload
        </Button>
      }
    >
      <p>Someone saved a newer version of this {what} while you were editing. Reload to see it; your unsaved changes will be discarded.</p>
    </Notice>
  );
}

export function Loading() {
  return (
    <p role="status" className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
      <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-border border-t-primary" />
      Loading…
    </p>
  );
}

/** Nothing to show, and what that means or what to do next. */
export function EmptyState({ icon = 'checkCircle', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed bg-card px-6 py-10 text-center">
      <Icon name={icon} className="mb-1 size-7 text-muted-foreground/70" />
      <p className="text-sm font-medium">{title}</p>
      {children ? <p className="max-w-md text-sm text-muted-foreground">{children}</p> : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}

export function Pager({ limit, offset, total, onChange }: { limit: number; offset: number; total: number; onChange: (offset: number) => void }) {
  if (total <= limit) {
    return (
      <p className="text-xs text-muted-foreground">
        {total} {total === 1 ? 'row' : 'rows'}
      </p>
    );
  }
  const last = Math.min(offset + limit, total);
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="mr-1 text-xs tabular-nums text-muted-foreground">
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

export function Badge({ tone = 'neutral', dot = false, className, children, ...props }: { tone?: Tone; dot?: boolean; className?: string; children: ReactNode; 'data-testid'?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset', BADGE_TONES[tone], className)} {...props}>
      {dot ? <span aria-hidden="true" className={cn('size-1.5 rounded-full bg-current', MARK_TONES[tone])} /> : null}
      {children}
    </span>
  );
}

/** A code a person scans or types (location, SKU, batch, order): monospaced so characters stay distinct. */
export function Code({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[0.95em] font-medium', className)}>{children}</span>;
}

/** Link to a record by its code. */
export function CodeLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="rounded-sm font-mono text-[0.95em] font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}
    </Link>
  );
}

export const textLink = 'rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Label/value pairs. */
export function Facts({ items, className }: { items: (readonly [label: string, value: ReactNode] | null | false | undefined)[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(6.5rem,auto)_1fr] gap-x-4 gap-y-1.5 text-sm', className)}>
      {items.map((item) =>
        item ? (
          <div key={item[0]} className="contents">
            <dt className="text-muted-foreground">{item[0]}</dt>
            <dd className="min-w-0 break-words">{item[1]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

/** Optional detail that stays out of the way until asked for. */
export function Disclosure({ title, description, children, className, defaultOpen = false }: { title: string; description?: ReactNode; children: ReactNode; className?: string; defaultOpen?: boolean }) {
  return (
    <details className={cn('group rounded-lg border bg-card', className)} open={defaultOpen}>
      <summary className="flex cursor-pointer select-none items-start gap-2 rounded-lg px-4 py-3 text-sm hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Icon name="chevronRight" className="mt-0.5 text-muted-foreground transition-transform group-open:rotate-90" />
        <span className="min-w-0">
          <span className="block font-medium">{title}</span>
          {description ? <span className="block text-[0.8125rem] text-muted-foreground">{description}</span> : null}
        </span>
      </summary>
      <div className="border-t px-4 py-4">{children}</div>
    </details>
  );
}

/** Initials and name; "Unassigned" is stated, not left blank. */
export function Person({ name }: { name: string | null | undefined }) {
  if (!name) return <span className="text-sm text-muted-foreground">Unassigned</span>;
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true" data-initials={initials} className="flex size-5 items-center justify-center rounded-full bg-secondary text-[0.625rem] font-semibold text-secondary-foreground before:content-[attr(data-initials)]" />
      {name}
    </span>
  );
}
