import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { EmptyState, ErrorMessage, Loading, Notice, textLink } from '@/components/page';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAllLocations, useZones } from '../setup/data';
import { useActiveTasks, useOpenExceptions } from './data';
import { buildPlan } from './layout';
import { exceptionsByPlace, tasksByPlace } from './marks';
import { LOAD_LEGEND, STEP_CLASS } from './steps';
import { needsALook, zoneOverviews, type PlaceState, type ZoneOverview } from './zones';

const ZONES_SHOWN = 12;
/** Above this, a zone shows the share of each state instead of one square per place. */
const SQUARES = 240;
/** Up to this many, each location is one segment of a full-width strip; above it, a grid of squares. */
const STRIP = 24;

const STATES: readonly (readonly [PlaceState, string])[] = [
  ['over', 'above a limit'],
  ['near', 'at 85 to 100%'],
  ['blocked', 'blocked'],
  ['unknown', 'without a known load'],
  ['empty', 'empty'],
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
      <ul aria-label="Zones" className="grid gap-2.5 sm:grid-cols-2">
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
          {[...LOAD_LEGEND, ['load-blocked', 'Blocked'] as const].map(([square, label]) => (
            <li key={label} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn('size-3 rounded-[2px] border border-input', square)} />
              {label}
            </li>
          ))}
        </ul>
        <p>Units are added up per zone. Utilization is per location, against its own limits: one square per location, and the colour counts goods on the way too, like the capacity check.</p>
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

/** A zone needs a look: an open exception, a place above a limit or a blocked place (`needsALook`). */
function ZoneCard({ zone }: { zone: ZoneOverview }) {
  const states = STATES.filter(([state]) => zone.counts[state]);
  const flagged = needsALook(zone);
  const severe = zone.exceptions > 0 || (zone.counts.over ?? 0) > 0;
  const planLink = (query: string) => `/manager/floor-plan?zone=${encodeURIComponent(zone.code)}${query}`;
  return (
    <li className={cn('flex min-w-0 flex-col rounded-lg border bg-card text-xs shadow-[0_1px_2px_rgb(16_24_40/0.05)]', flagged && 'border-l-[3px]', flagged && (severe ? 'border-l-error' : 'border-l-warning'))}>
      <div className="flex items-start justify-between gap-2 px-3 pt-2.5">
        <p className="min-w-0">
          <Link to={planLink('')} className="break-words rounded-sm text-[0.875rem] font-semibold leading-5 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {zone.name}
          </Link>
          <span className="ml-1.5 font-mono text-[0.6875rem] text-muted-foreground">{zone.code}</span>
        </p>
        <span className="shrink-0 rounded-md bg-secondary px-1.5 py-0.5 text-[0.6875rem] font-medium text-secondary-foreground">{zone.area}</span>
      </div>

      {/* Zone quantities: units, added up over the zone. No percentage: limits are per location. */}
      <dl aria-label={`Units in zone ${zone.name}`} className="flex flex-wrap items-end gap-x-5 gap-y-1 px-3 pt-1.5">
        <div>
          <dt className="sr-only">Stored</dt>
          <dd className="flex items-baseline gap-1.5">
            <span data-figure className="text-[1.375rem] font-semibold leading-7 tracking-tight">
              {zone.stored}
            </span>
            <span className="text-muted-foreground">{zone.stored === 1 ? 'unit stored' : 'units stored'}</span>
          </dd>
        </div>
        {zone.onTheWay > 0 ? <Quantity label="On the way" value={zone.onTheWay} /> : null}
        {zone.unidentified > 0 ? <Quantity label="Unidentified" value={zone.unidentified} warn /> : null}
      </dl>

      {/* Location utilization: one square per place, each against its own limits. */}
      <div className="space-y-1.5 px-3 pb-2.5 pt-2">
        <p className="flex items-baseline justify-between gap-2 text-[0.6875rem] text-muted-foreground">
          <span>Location utilization</span>
          <span data-figure>
            {zone.places.length} {zone.places.length === 1 ? 'location' : 'locations'}
          </span>
        </p>
        {zone.places.length > SQUARES ? (
          <span aria-hidden="true" className="flex h-3 gap-0.5">
            {(Object.entries(zone.counts) as [PlaceState, number][]).map(([state, count]) => (
              <span key={state} className={cn('min-w-1 rounded-[2px] border border-input', className(state))} style={{ flexGrow: count, flexBasis: 0 }} />
            ))}
          </span>
        ) : zone.places.length <= STRIP ? (
          <span aria-hidden="true" className="flex h-3.5 gap-[3px]">
            {zone.places.map((state, index) => (
              <span key={index} className={cn('min-w-0 flex-1 rounded-[2px] border border-input', className(state))} />
            ))}
          </span>
        ) : (
          <span aria-hidden="true" className="grid grid-cols-[repeat(auto-fill,minmax(0.875rem,1fr))] gap-[3px]">
            {zone.places.map((state, index) => (
              <span key={index} className={cn('h-3.5 rounded-[2px] border border-input', className(state))} />
            ))}
          </span>
        )}
        {states.length > 0 ? (
          <ul aria-label={`Locations of zone ${zone.name} by state`} className="flex flex-wrap gap-1">
            {states.map(([state, label]) => (
              <li key={state} className={cn('flex items-center gap-1 rounded-md border px-1.5 py-px', state === 'over' || state === 'blocked' ? 'border-control-border font-medium text-foreground' : 'border-border text-muted-foreground')}>
                <span aria-hidden="true" className={cn('size-2.5 rounded-[2px] border border-input', className(state))} />
                <span data-figure>{zone.counts[state]}</span> {label}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {zone.fullest || zone.exceptions > 0 || zone.tasks > 0 ? (
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2 tabular-nums">
          {zone.fullest ? (
            <span className="min-w-0">
              <span className="text-muted-foreground">Fullest </span>
              <Link to={`/manager/floor-plan?location=${encodeURIComponent(zone.fullest.code)}`} className={`${textLink} font-mono`}>
                {zone.fullest.code}
              </Link>{' '}
              <span className="font-medium">{zone.fullest.text}</span>
            </span>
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

function Quantity({ label, value, warn = false }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="pb-0.5">
      <dt className="text-[0.6875rem] text-muted-foreground">{label}</dt>
      <dd data-figure className={cn('flex items-center gap-1 text-[0.8125rem] font-semibold leading-4', warn && 'text-warning')}>
        {warn ? <Icon name="alert" className="size-3.5" /> : null}
        {value}
      </dd>
    </div>
  );
}
