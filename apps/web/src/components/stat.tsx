import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icons';
import { MARK_TONES, type Tone } from './tone';

/** A row of figures that belong together. */
export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('grid grid-cols-2 gap-3 xl:grid-cols-4', className)}>{children}</dl>;
}

/**
 * One labelled figure. `tone` marks a figure that needs attention (with an icon, never colour
 * alone); `to` links to the screen where it is handled.
 */
export function Stat({ label, value, note, to, tone = 'neutral', icon }: { label: string; value: ReactNode; note?: ReactNode; to?: string; tone?: Tone; icon?: IconName }) {
  return (
    <div className={cn('relative rounded-lg border bg-card px-3 py-2.5 shadow-[0_1px_2px_rgb(16_24_40/0.05)] sm:px-4 sm:py-3', tone === 'warn' && 'border-warning/45', tone === 'bad' && 'border-error/45', to && 'transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-ring/60')}>
      <dt className="flex items-center justify-between gap-2 text-[0.8125rem] text-muted-foreground">
        {to ? (
          // The whole tile is the link's target; its name stays the label.
          <Link to={to} className="outline-none after:absolute after:inset-0 after:rounded-lg">
            {label}
          </Link>
        ) : (
          label
        )}
        {icon ? <Icon name={icon} className={MARK_TONES[tone]} /> : null}
      </dt>
      <dd className="mt-0.5">
        <span className="text-[1.625rem] font-semibold leading-tight tracking-tight tabular-nums sm:text-[1.75rem]">{value}</span>
        {note ? <span className="block text-[0.8125rem] leading-5 text-muted-foreground sm:ml-2 sm:inline">{note}</span> : null}
      </dd>
    </div>
  );
}
