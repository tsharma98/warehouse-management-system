import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon, type IconName } from '@/components/icons';
import { Notice, textLink } from '@/components/page';
import type { Tone } from '@/components/tone';
import { cn } from '@/lib/utils';
import { formatDateTime } from '../tasks/data';
import type { AttentionEntry, AttentionItem } from './attention';

/**
 * The ranked list. Many problems of one kind are one line with their number; it opens to all of
 * them. So the list stays short without leaving anything out.
 */
export function AttentionList({ entries, missing, loading, partial, timezone }: { entries: AttentionEntry[]; missing: string[]; loading: boolean; /** Sources with more records than were read. */ partial: string[]; timezone?: string }) {
  return (
    <div className="space-y-2">
      {!loading && missing.length > 0 ? (
        <Notice tone="warn" role="status">
          <p>Not complete: {missing.join(', ')} could not be read.</p>
        </Notice>
      ) : null}
      {partial.length > 0 ? (
        <Notice tone="warn" role="status">
          <p>Not complete: there are more {partial.join(' and ')} than this list reads. Use their own screens for all of them.</p>
        </Notice>
      ) : null}
      {loading ? <p role="status" className="text-xs text-muted-foreground">Reading {missing.join(', ')}…</p> : null}
      {entries.length === 0 && missing.length === 0 ? (
        <p className="flex items-center gap-2 py-4 text-sm">
          <Icon name="checkCircle" className="size-5 text-emerald-600" />
          Nothing waits for you.
        </p>
      ) : null}
      <ol aria-label="Needs attention" className="-mx-1.5 space-y-px">
        {entries.map((entry) => ('items' in entry ? <Group key={entry.key} group={entry} timezone={timezone} /> : <Single key={entry.key} item={entry} timezone={timezone} />))}
      </ol>
    </div>
  );
}

/** Severity as a rail and a tinted icon. The kind is always written too: never colour alone. */
const RAIL: Record<Tone, string> = { neutral: 'bg-neutral/40', info: 'bg-info', good: 'bg-success', warn: 'bg-chart-pending', bad: 'bg-error' };

function Marker({ tone, icon }: { tone: Tone; icon: IconName }) {
  return (
    <>
      <span aria-hidden="true" className={cn('absolute inset-y-2 left-0 w-[3px] rounded-full', RAIL[tone])} />
      <span aria-hidden="true" className={cn('mt-px flex size-7 shrink-0 items-center justify-center rounded-md', TILE[tone])}>
        <Icon name={icon} className="size-4" />
      </span>
    </>
  );
}
const TILE: Record<Tone, string> = { neutral: 'bg-neutral-subtle text-neutral', info: 'bg-info-subtle text-info', good: 'bg-success-subtle text-success', warn: 'bg-warning-subtle text-warning', bad: 'bg-error-subtle text-error' };

function Single({ item, timezone, nested = false }: { item: AttentionItem; timezone?: string; nested?: boolean }) {
  return (
    <li className={cn('relative flex gap-2.5 rounded-md py-2 pl-3 pr-1.5 hover:bg-muted/70', nested && 'py-1.5')}>
      <Marker tone={item.tone} icon={item.icon} />
      <Text
        title={
          <Link to={item.to} className="min-w-0 break-words rounded-sm font-medium outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring">
            {item.title}
          </Link>
        }
        kind={item.kind}
        detail={item.detail}
      >
        {item.since ? <span className="block text-[0.6875rem] text-muted-foreground">Since {formatDateTime(item.since, timezone)}</span> : null}
      </Text>
    </li>
  );
}

function Group({ group, timezone }: { group: Extract<AttentionEntry, { items: AttentionItem[] }>; timezone?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-0.5">
      <div className="relative flex gap-2.5 rounded-md py-2 pl-3 pr-1.5">
        <Marker tone={group.tone} icon={group.icon} />
        <Text title={<span className="min-w-0 break-words font-medium">{group.title}</span>} kind={group.kind} detail={group.detail}>
          <button type="button" className={`${textLink} mt-0.5 inline-flex items-center gap-0.5 text-[0.8125rem]`} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show all'} ${group.title}`} onClick={() => setOpen(!open)}>
            <Icon name="chevronRight" className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
            {open ? 'Hide' : `Show all ${group.items.length}`}
          </button>
        </Text>
      </div>
      {open ? (
        <ol aria-label={group.title} className="mb-1 ml-[1.375rem] max-h-80 overflow-y-auto border-l pl-1.5 pr-1">
          {group.items.map((item) => (
            <Single key={item.key} item={item} timezone={timezone} nested />
          ))}
        </ol>
      ) : null}
    </li>
  );
}

const Text = ({ title, kind, detail, children }: { title: ReactNode; kind: string; detail: string; children?: ReactNode }) => (
  <span className="min-w-0 flex-1 text-[0.8125rem] leading-5">
    <span className="flex items-baseline justify-between gap-2">
      {title}
      <span className="shrink-0 text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">{kind}</span>
    </span>
    {detail ? <span className="block break-words text-[0.75rem] leading-[1.125rem] text-muted-foreground">{detail}</span> : null}
    {children}
  </span>
);
