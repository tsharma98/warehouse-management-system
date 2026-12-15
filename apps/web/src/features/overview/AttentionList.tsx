import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon, type IconName } from '@/components/icons';
import { Notice, textLink } from '@/components/page';
import type { Tone } from '@/components/tone';
import { cn } from '@/lib/utils';
import { formatDateTime } from '../tasks/data';
import type { AttentionEntry, AttentionItem } from './attention';

/**
 * The ranked list, as rows of one surface. Many problems of one kind are one row with their
 * number; it opens to all of them. So the list stays short without leaving anything out.
 */
export function AttentionList({ entries, missing, loading, partial, timezone }: { entries: AttentionEntry[]; missing: string[]; loading: boolean; /** Sources with more records than were read. */ partial: string[]; timezone?: string }) {
  const notices = (!loading && missing.length > 0) || partial.length > 0 || loading;
  return (
    <div>
      {notices ? (
        <div className="space-y-2 px-4 pb-3">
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
        </div>
      ) : null}
      {entries.length === 0 && missing.length === 0 ? (
        <p className="flex items-center gap-2 px-4 pb-4 text-sm">
          <Icon name="checkCircle" className="size-5 text-emerald-600" />
          Nothing waits for you.
        </p>
      ) : null}
      <ol aria-label="Needs attention" className={cn('divide-y', entries.length > 0 && 'border-t')}>
        {entries.map((entry) => ('items' in entry ? <Group key={entry.key} group={entry} timezone={timezone} /> : <Single key={entry.key} item={entry} timezone={timezone} />))}
      </ol>
    </div>
  );
}

/** Severity as a tinted icon and a labelled badge: the kind is always written, never colour alone. */
const TILE: Record<Tone, string> = { neutral: 'bg-neutral-subtle text-neutral', info: 'bg-info-subtle text-info', good: 'bg-success-subtle text-success', warn: 'bg-warning-subtle text-warning', bad: 'bg-error-subtle text-error' };
/** Only critical and warning kinds are coloured; the rest stay quiet. */
const KIND: Record<Tone, string> = { neutral: 'bg-neutral-subtle text-neutral', info: 'bg-neutral-subtle text-neutral', good: 'bg-neutral-subtle text-neutral', warn: 'bg-warning-subtle text-warning', bad: 'bg-error-subtle text-error' };

function Tile({ tone, icon, small = false }: { tone: Tone; icon: IconName; small?: boolean }) {
  return (
    <span aria-hidden="true" className={cn('flex shrink-0 items-center justify-center rounded-lg', small ? 'size-7' : 'size-9', TILE[tone])}>
      <Icon name={icon} className={small ? 'size-3.5' : 'size-[1.125rem]'} />
    </span>
  );
}

function Single({ item, timezone, nested = false }: { item: AttentionItem; timezone?: string; nested?: boolean }) {
  return (
    <li className={cn('relative flex items-start gap-3 hover:bg-muted/60', nested ? 'py-2 pl-3 pr-3' : 'px-4 py-3')}>
      <Tile tone={item.tone} icon={item.icon} small={nested} />
      <Text
        title={
          <Link to={item.to} className="min-w-0 break-words rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring">
            {item.title}
          </Link>
        }
        kind={item.kind}
        tone={item.tone}
        detail={item.detail}
        small={nested}
      >
        {item.since ? <span className="block text-[0.6875rem] leading-4 text-muted-foreground tabular-nums">Since {formatDateTime(item.since, timezone)}</span> : null}
      </Text>
      <Icon name="chevronRight" className="mt-2.5 size-4 text-muted-foreground" />
    </li>
  );
}

function Group({ group, timezone }: { group: Extract<AttentionEntry, { items: AttentionItem[] }>; timezone?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className="flex items-start gap-3 px-4 py-3">
        <Tile tone={group.tone} icon={group.icon} />
        <Text title={<span className="min-w-0 break-words">{group.title}</span>} kind={group.kind} tone={group.tone} detail={group.detail}>
          <button type="button" className={`${textLink} mt-1 inline-flex items-center gap-0.5 text-xs font-medium`} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show all'} ${group.title}`} onClick={() => setOpen(!open)}>
            <Icon name="chevronRight" className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
            {open ? 'Hide' : `Show all ${group.items.length}`}
          </button>
        </Text>
      </div>
      {open ? (
        <ol aria-label={group.title} className="mb-3 ml-16 mr-4 max-h-80 divide-y overflow-y-auto rounded-lg border">
          {group.items.map((item) => (
            <Single key={item.key} item={item} timezone={timezone} nested />
          ))}
        </ol>
      ) : null}
    </li>
  );
}

const Text = ({ title, kind, tone, detail, small = false, children }: { title: ReactNode; kind: string; tone: Tone; detail: string; small?: boolean; children?: ReactNode }) => (
  <span className="min-w-0 flex-1">
    <span className="flex items-start justify-between gap-2">
      <span className={cn('min-w-0 font-semibold', small ? 'text-[0.8125rem] leading-5' : 'text-sm leading-5')}>{title}</span>
      <span className={cn('mt-px shrink-0 rounded-md px-1.5 py-px text-[0.6875rem] font-medium leading-4', KIND[tone])}>{kind}</span>
    </span>
    {detail ? <span className="mt-0.5 block break-words text-xs leading-[1.125rem] text-muted-foreground">{detail}</span> : null}
    {children}
  </span>
);
