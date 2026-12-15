import { useState } from 'react';
import { Link } from 'react-router';
import { Icon, type IconName } from '@/components/icons';
import { EmptyState, ErrorMessage, Loading, Notice, textLink } from '@/components/page';
import { Button } from '@/components/ui/button';
import { humanize } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { useAllLocations, useZones } from '../setup/data';
import { useActiveTasks, useOpenExceptions } from './data';
import { buildPlan } from './layout';
import { exceptionsByPlace, tasksByPlace } from './marks';
import type { LoadStep } from './load';
import { STEP_CLASS } from './steps';
import { needsALook, zoneOverviews, type PlaceRow, type PlaceState, type ZoneOverview } from './zones';

const ZONES_SHOWN = 12;

const STATES: readonly (readonly [PlaceState, string])[] = [
  ['over', 'above a limit'],
  ['near', 'at 85 to 100%'],
  ['blocked', 'blocked'],
  ['unknown', 'without a known load'],
  ['empty', 'empty'],
];
const LEGEND: readonly (readonly [mark: string, label: string])[] = [
  ['h-1.5 rounded-full bg-chart-available', 'Below 85%'],
  ['h-1.5 rounded-full bg-amber-500', '85 to 100%'],
  ['h-1.5 rounded-full bg-red-600', 'Above the limit'],
  ['h-1.5 rounded-full load-blocked', 'Blocked'],
  ['h-0 border-t border-dashed border-control-border', 'No limit, or load unknown'],
];
const className = (state: PlaceState) => (state === 'blocked' ? 'load-blocked' : STEP_CLASS[state]);

/**
 * The warehouse by zone, for the control tower: one card per zone, whatever the number of
 * locations. Places are drawn as small squares; the floor plan names and opens them.
 */
export function ZoneSummary({ warehouseId }: { warehouseId: string }) {
  const [all, setAll] = useState(false);
  const zones = useZones(warehouseId);
  const locations = useAllLocations(warehouseId);
  const tasks = useActiveTasks(warehouseId);
  const exceptions = useOpenExceptions(warehouseId);
  const failed = [zones, locations].filter((query) => query.isError);
  if (failed.length > 0) return <ErrorMessage error={failed[0]!.error} onRetry={() => failed.forEach((query) => void query.refetch())} />;
  if (!zones.data || !locations.data) return <Loading />;
  if (zones.data.items.length === 0) {
    return (
      <EmptyState
        icon="floorPlan"
        title="No zones yet"
        action={
          <Button asChild variant="outline">
            <Link to="/manager/setup/zones">Set up zones</Link>
          </Button>
        }
      >
        Add a zone, then its locations.
      </EmptyState>
    );
  }

  const plan = buildPlan(
    zones.data.items,
    locations.data.items.filter((location) => location.active),
  );
  const work = tasksByPlace(tasks.data?.items ?? []);
  const problems = exceptionsByPlace(exceptions.data?.items ?? [], locations.data.items, tasks.data?.items ?? []);
  const overviews = zoneOverviews(plan.areas, work.at, problems.at);
  const hidden = overviews.slice(ZONES_SHOWN);
  const hiddenProblems = hidden.filter(needsALook).length;
  const noPlace = [
    work.elsewhere.length > 0 ? `${work.elsewhere.length} active ${work.elsewhere.length === 1 ? 'task' : 'tasks'} (packing and dispatch)` : null,
    problems.elsewhere.length > 0 ? `${problems.elsewhere.length} open ${problems.elsewhere.length === 1 ? 'exception' : 'exceptions'}` : null,
  ].filter(Boolean);
  return (
    <div className="space-y-3">
      {tasks.isError || exceptions.isError ? (
        <Notice tone="warn" role="status">
          <p>{[tasks.isError ? 'Tasks' : null, exceptions.isError ? 'Exceptions' : null].filter(Boolean).join(' and ')} could not be read, so their numbers are missing here.</p>
        </Notice>
      ) : null}
      {!locations.data.complete || tasks.data?.complete === false || exceptions.data?.complete === false ? (
        <Notice tone="warn" role="status">
          <p>This warehouse has more records than this view reads, so its numbers are too low. Use the lists for exact figures.</p>
        </Notice>
      ) : null}
      <ul aria-label="Zones" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18.5rem),1fr))] gap-4">
        {(all ? overviews : overviews.slice(0, ZONES_SHOWN)).map((zone) => (
          <ZoneCard key={zone.id} zone={zone} />
        ))}
      </ul>
      {hidden.length > 0 ? (
        <p className="text-sm">
          <button type="button" className={textLink} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer zones' : `Show ${hidden.length} more ${hidden.length === 1 ? 'zone' : 'zones'}`}
          </button>
          {!all && hiddenProblems > 0 ? <span className="text-amber-800"> · {hiddenProblems} with an open exception, a blocked place or a place above a limit</span> : null}
        </p>
      ) : null}
      <div className="space-y-1.5 text-xs text-muted-foreground">
        <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-1.5">
          {LEGEND.map(([mark, label]) => (
            <li key={label} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn('w-4', mark)} />
              {label}
            </li>
          ))}
        </ul>
        <p>Units are added up per zone. Utilization is per location, against its own tighter limit, and counts goods on the way too, like the capacity check.</p>
        {noPlace.length > 0 ? <p>Without a recorded place: {noPlace.join(', ')}.</p> : null}
        {plan.empty.length > 0 ? (
          <p>
            Without an active location:{' '}
            {plan.empty
              .slice(0, 5)
              .map((zone) => zone.name)
              .join(', ')}
            {plan.empty.length > 5 ? ` and ${plan.empty.length - 5} more zones` : ''}.
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Location rows shown on a card; the floor plan opens all of them. */
const ROWS = 4;

const ICON_TINT: Record<string, string> = { In: 'bg-info-subtle text-info', Storage: 'bg-primary-subtle text-primary', Out: 'bg-neutral-subtle text-neutral' };

/** An icon from the zone's own locations: its flow area, then a capability every place shares. */
function zoneIcon(zone: ZoneOverview): IconName {
  if (zone.area === 'In') return 'inbound';
  if (zone.area === 'Out') return 'truck';
  if (zone.capabilities.includes('CHILLED')) return 'cold';
  if (zone.capabilities.includes('CHEMICAL')) return 'chemical';
  return 'box';
}

/** A zone needs a look: an open exception, a place above a limit or a blocked place (`needsALook`). */
function ZoneCard({ zone }: { zone: ZoneOverview }) {
  const states = STATES.filter(([state]) => zone.counts[state]);
  const flagged = needsALook(zone);
  const severe = zone.exceptions > 0 || (zone.counts.over ?? 0) > 0;
  const planLink = (query: string) => `/manager/floor-plan?zone=${encodeURIComponent(zone.code)}${query}`;
  const shown = zone.rows.slice(0, ROWS);
  const more = zone.rows.length - shown.length;
  const fullestHidden = zone.fullest && !shown.some((row) => row.code === zone.fullest!.code);
  const kind = [humanize(zone.types.join(', ')), zone.capabilities.map((tag) => humanize(tag).toLowerCase()).join(', ')].filter(Boolean).join(' · ');
  return (
    <li className={cn('flex min-w-0 flex-col rounded-[10px] border bg-card p-4 text-[0.8125rem]', flagged && (severe ? 'border-error/40' : 'border-warning/40'))}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', ICON_TINT[zone.area] ?? ICON_TINT.Storage)}>
          <Icon name={zoneIcon(zone)} className="size-[1.125rem]" />
        </span>
        <div className="min-w-0 flex-1">
          <Link to={planLink('')} className="group inline-flex max-w-full items-center gap-1 rounded-sm text-[0.9375rem] font-semibold leading-5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="break-words">{zone.name}</span>
            <Icon name="chevronRight" className="size-3.5 text-muted-foreground group-hover:text-primary" />
          </Link>
          <p className="text-xs leading-4 text-muted-foreground">
            {kind}
            <span className="font-mono"> · {zone.code}</span>
          </p>
        </div>
      </div>

      {/* Zone quantities: units, added up over the zone. No percentage: limits are per location. */}
      <div className="mt-3 flex items-end justify-between gap-3">
        <dl aria-label={`Units in zone ${zone.name}`} className="flex min-w-0 flex-wrap items-end gap-x-5 gap-y-1">
          <div>
            <dt className="sr-only">Stored</dt>
            <dd className="flex items-baseline gap-1.5">
              <span className="text-[1.75rem] font-semibold leading-8 tracking-tight tabular-nums">{zone.stored}</span>
              <span className="text-xs text-muted-foreground">{zone.stored === 1 ? 'unit stored' : 'units stored'}</span>
            </dd>
          </div>
          {zone.onTheWay > 0 ? <Quantity label="On the way" value={zone.onTheWay} /> : null}
          {zone.unidentified > 0 ? <Quantity label="Unidentified" value={zone.unidentified} warn /> : null}
        </dl>
        <span className="shrink-0 pb-1 text-xs text-muted-foreground tabular-nums">
          {zone.places.length} {zone.places.length === 1 ? 'location' : 'locations'}
        </span>
      </div>

      {/* Location utilization: each place against its own limits, the most pressing first. */}
      <div className="my-3 border-t pt-3">
        <p className="mb-2 flex items-baseline justify-between gap-2 text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
          <span>Location utilization</span>
          {more > 0 ? <span className="font-normal normal-case tracking-normal">most pressing first</span> : null}
        </p>
        <ul aria-label={`Locations of zone ${zone.name}`} className="space-y-2">
          {shown.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </ul>
        {more > 0 || fullestHidden ? (
          <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
            {fullestHidden ? (
              <span className="text-muted-foreground">
                Fullest{' '}
                <Link to={`/manager/floor-plan?location=${encodeURIComponent(zone.fullest!.code)}`} className={`${textLink} font-mono`}>
                  {zone.fullest!.code}
                </Link>{' '}
                <span className="font-medium text-foreground">{zone.fullest!.text}</span>
              </span>
            ) : null}
            {more > 0 ? (
              <Link to={planLink('')} className={cn(textLink, 'ml-auto')}>
                {more} more {more === 1 ? 'location' : 'locations'}
              </Link>
            ) : null}
          </p>
        ) : null}
      </div>

      {states.length > 0 || zone.exceptions > 0 || zone.tasks > 0 ? (
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2.5 text-xs tabular-nums">
          {states.length > 0 ? (
            <ul aria-label={`Locations of zone ${zone.name} by state`} className="flex flex-wrap gap-x-3 gap-y-1">
              {states.map(([state, label]) => (
                <li key={state} className={cn('flex items-center gap-1', state === 'over' || state === 'blocked' ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                  <span aria-hidden="true" className={cn('size-2.5 rounded-[2px] border border-input', className(state))} />
                  {zone.counts[state]} {label}
                </li>
              ))}
            </ul>
          ) : null}
          <span className="ml-auto flex items-center gap-3">
            {zone.exceptions > 0 ? (
              <span className="flex items-center gap-1 font-medium text-error">
                <Icon name="alert" className="size-3.5" />
                {zone.exceptions} open {zone.exceptions === 1 ? 'exception' : 'exceptions'}
              </span>
            ) : null}
            {zone.tasks > 0 ? (
              <Link to={planLink('&colour=work')} className={cn(textLink, 'flex items-center gap-1')}>
                <Icon name="tasks" className="size-3.5" />
                {zone.tasks} active {zone.tasks === 1 ? 'task' : 'tasks'}
              </Link>
            ) : null}
          </span>
        </div>
      ) : null}
    </li>
  );
}

const FILL_TONE: Partial<Record<LoadStep, string>> = { over: 'bg-red-600', near: 'bg-amber-500' };
const TEXT_TONE: Partial<Record<LoadStep, string>> = { over: 'font-semibold text-error', near: 'font-medium text-warning', empty: 'text-muted-foreground', unknown: 'text-muted-foreground' };

/** One location: its code, a thin bar of its own utilization, and the figure. No limit, no bar. */
function Row({ row }: { row: PlaceRow }) {
  const blocked = row.state === 'blocked';
  const notes = [
    row.onTheWay > 0 ? `incl. ${row.onTheWay} on the way` : null,
    row.unidentified > 0 ? `incl. ${row.unidentified} unidentified` : null,
    row.weightUnknown ? 'weight unknown' : null,
  ].filter(Boolean);
  return (
    <li className="grid grid-cols-[minmax(0,6.5rem)_minmax(2.5rem,1fr)_auto] items-center gap-x-3 gap-y-0.5">
      <Link to={`/manager/floor-plan?location=${encodeURIComponent(row.code)}`} className={cn(textLink, 'truncate font-mono text-xs')}>
        {row.code}
      </Link>
      {row.percent === null ? (
        <span aria-hidden="true" className="h-0 border-t border-dashed border-control-border" />
      ) : (
        <span aria-hidden="true" className={cn('h-1.5 overflow-hidden rounded-full', blocked ? 'load-blocked' : 'bg-chart-track')}>
          <span className={cn('block h-full rounded-full', FILL_TONE[row.step] ?? 'bg-chart-available')} style={{ width: `${Math.min(100, row.percent)}%`, minWidth: row.percent > 0 ? 2 : 0 }} />
        </span>
      )}
      <span className={cn('text-right text-xs tabular-nums', TEXT_TONE[row.step])}>{row.text}</span>
      {blocked || notes.length > 0 ? (
        <span className="col-span-2 col-start-2 text-[0.6875rem] leading-4 text-muted-foreground">
          {blocked ? <span className="font-medium text-foreground">Blocked: takes no new goods</span> : null}
          {blocked && notes.length > 0 ? ' · ' : null}
          {notes.join(' · ')}
        </span>
      ) : null}
    </li>
  );
}

function Quantity({ label, value, warn = false }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="pb-1">
      <dt className="text-[0.6875rem] leading-4 text-muted-foreground">{label}</dt>
      <dd className={cn('flex items-center gap-1 text-[0.8125rem] font-semibold leading-4 tabular-nums', warn && 'text-warning')}>
        {warn ? <Icon name="alert" className="size-3.5" /> : null}
        {value}
      </dd>
    </div>
  );
}
