import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Notice, textLink } from '@/components/page';
import { MARK_TONES } from '@/components/tone';
import { cn } from '@/lib/utils';
import { formatDateTime } from '../tasks/data';
import type { AttentionItem } from './attention';

const SHOWN = 6;

/** What waits for a manager, most urgent first. Each entry opens the place where it is solved. */
export function AttentionList({ items, missing, loading, timezone }: { items: AttentionItem[]; missing: string[]; loading: boolean; timezone?: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <div className="space-y-2">
      {!loading && missing.length > 0 ? (
        <Notice tone="warn" role="status">
          <p>Not complete: {missing.join(', ')} could not be read.</p>
        </Notice>
      ) : null}
      {loading ? <p role="status" className="text-xs text-muted-foreground">Reading {missing.join(', ')}…</p> : null}
      {items.length === 0 && missing.length === 0 ? (
        <p className="flex items-center gap-2 py-4 text-sm">
          <Icon name="checkCircle" className="size-5 text-emerald-600" />
          Nothing waits for you.
        </p>
      ) : null}
      <ol aria-label="Needs attention" className="divide-y">
        {shown.map((item) => (
          <li key={item.key} className="relative flex gap-2.5 py-2.5 first:pt-0 hover:bg-muted/60">
            <Icon name={item.icon} className={cn('mt-0.5 size-4.5 shrink-0', MARK_TONES[item.tone])} />
            <span className="min-w-0 flex-1 text-sm leading-5">
              <span className="flex items-baseline justify-between gap-2">
                <Link to={item.to} className="min-w-0 break-words rounded-sm font-medium outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring">
                  {item.title}
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground">{item.kind}</span>
              </span>
              <span className="block break-words text-[0.8125rem] text-muted-foreground">{item.detail}</span>
              {item.since ? <span className="block text-xs text-muted-foreground">Since {formatDateTime(item.since, timezone)}</span> : null}
            </span>
          </li>
        ))}
      </ol>
      {items.length > SHOWN ? (
        <button type="button" className={`${textLink} text-sm`} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      ) : null}
    </div>
  );
}
