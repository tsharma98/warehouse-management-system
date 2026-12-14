import { cn } from '@/lib/utils';
import type { Tone } from './tone';

const FILL: Record<Tone, string> = { neutral: 'bg-chart-other', info: 'bg-chart-available', good: 'bg-emerald-600', warn: 'bg-amber-500', bad: 'bg-red-600' };

/** Share of `total` as 0–100 for drawing only; the exact numbers are always printed beside the bar. */
export const share = (value: number, total: number): number => (total <= 0 ? 0 : Math.min(100, Math.max(0, (value / total) * 100)));

/** Same thresholds as the planning advice: a warning from 85% of a limit, critical above it. */
export const utilizationTone = (used: number, limit: number): Tone => (used > limit ? 'bad' : used > 0 && used * 100 >= limit * 85 ? 'warn' : 'info');

export function Meter({ value, total, tone = 'info', label, className }: { value: number; total: number; tone?: Tone; label: string; className?: string }) {
  return (
    <div role="img" aria-label={label} title={label} className={cn('h-1.5 w-full overflow-hidden rounded-full bg-chart-track', className)}>
      <div className={cn('h-full rounded-full', FILL[tone])} style={{ width: `${share(value, total)}%` }} />
    </div>
  );
}

export interface Segment {
  label: string;
  value: number;
  /** Tailwind background class of a chart token. */
  color: string;
}

/** One whole split into parts, without a legend: only where the numbers stand beside it. */
export function SplitBar({ segments, label, className }: { segments: Segment[]; label: string; className?: string }) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  const percent = (value: number) => `${((value / total) * 100).toFixed(value / total < 0.1 ? 1 : 0)}%`;
  return (
    <div role="img" aria-label={`${label}: ${segments.map((segment) => `${segment.label} ${segment.value}`).join(', ')}`} className={cn('flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-card', className)}>
      {total === 0 ? <div className="w-full bg-chart-track" /> : null}
      {segments.map((segment) =>
        segment.value > 0 ? <div key={segment.label} className={cn('h-full min-w-1', segment.color)} style={{ flexGrow: segment.value, flexBasis: 0 }} title={`${segment.label}: ${segment.value} (${percent(segment.value)})`} /> : null,
      )}
    </div>
  );
}

/** One whole split into parts, with a legend that names and counts every part. */
export function SegmentedBar({ segments, label }: { segments: Segment[]; label: string }) {
  return (
    <div className="space-y-3">
      <SplitBar segments={segments} label={label} />
      <ul className="grid gap-x-6 gap-y-1.5 text-[0.8125rem] sm:grid-cols-2 xl:grid-cols-3">
        {segments.map((segment) => (
          <li key={segment.label} className="flex items-center gap-2">
            <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-sm', segment.color)} />
            <span className="text-muted-foreground">{segment.label}</span>
            <span className="ml-auto font-medium tabular-nums">{segment.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
