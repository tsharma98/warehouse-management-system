import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Notice, textLink } from '@/components/page';
import { MARK_TONES } from '@/components/tone';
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
      <ol aria-label="Needs attention" className="divide-y">
        {entries.map((entry) => ('items' in entry ? <Group key={entry.key} group={entry} timezone={timezone} /> : <Single key={entry.key} item={entry} timezone={timezone} />))}
      </ol>
    </div>
  );
}

function Single({ item, timezone }: { item: AttentionItem; timezone?: string }) {
  return (
    <li className="relative flex gap-2.5 py-2.5 first:pt-0 hover:bg-muted/60">
      <Icon name={item.icon} className={cn('mt-0.5 size-4.5 shrink-0', MARK_TONES[item.tone])} />
      <Text
        title={
          <Link to={item.to} className="min-w-0 break-words rounded-sm font-medium outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring">
            {item.title}
          </Link>
        }
        kind={item.kind}
        detail={item.detail}
      >
        {item.since ? <span className="block text-xs text-muted-foreground">Since {formatDateTime(item.since, timezone)}</span> : null}
      </Text>
    </li>
  );
}

function Group({ group, timezone }: { group: Extract<AttentionEntry, { items: AttentionItem[] }>; timezone?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-2.5 first:pt-0">
      <div className="flex gap-2.5">
        <Icon name={group.icon} className={cn('mt-0.5 size-4.5 shrink-0', MARK_TONES[group.tone])} />
        <Text title={<span className="min-w-0 break-words font-medium">{group.title}</span>} kind={group.kind} detail={group.detail}>
          <button type="button" className={`${textLink} text-[0.8125rem]`} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show all'} ${group.title}`} onClick={() => setOpen(!open)}>
            {open ? 'Hide' : `Show all ${group.items.length}`}
          </button>
        </Text>
      </div>
      {open ? (
        <ol aria-label={group.title} className="mt-2 max-h-80 divide-y overflow-y-auto border-l-2 pl-3 pr-1">
          {group.items.map((item) => (
            <Single key={item.key} item={item} timezone={timezone} />
          ))}
        </ol>
      ) : null}
    </li>
  );
}

const Text = ({ title, kind, detail, children }: { title: ReactNode; kind: string; detail: string; children?: ReactNode }) => (
  <span className="min-w-0 flex-1 text-sm leading-5">
    <span className="flex items-baseline justify-between gap-2">
      {title}
      <span className="shrink-0 text-xs text-muted-foreground">{kind}</span>
    </span>
    <span className="block break-words text-[0.8125rem] text-muted-foreground">{detail}</span>
    {children}
  </span>
);
