import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { EmptyState, ErrorMessage, Loading, Notice, textLink } from '@/components/page';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAllLocations, useZones } from '../setup/data';
import { useActiveTasks, useOpenExceptions } from './data';
import { buildPlan } from './layout';
import { units } from './load';
import { exceptionsByPlace, tasksByPlace } from './marks';
import { LOAD_LEGEND, STEP_CLASS } from './steps';
import { needsALook, zoneOverviews, type PlaceState, type ZoneOverview } from './zones';

const ZONES_SHOWN = 12;
/** Above this, a zone shows the share of each state instead of one square per place. */
const SQUARES = 240;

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
        <p>One square per location. The colour counts goods on the way too, like the capacity check.</p>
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

function ZoneCard({ zone }: { zone: ZoneOverview }) {
  const states = STATES.filter(([state]) => zone.counts[state]);
  const stored = [`${units(zone.stored)} stored`];
  if (zone.onTheWay > 0) stored.push(`${zone.onTheWay} on the way`);
  if (zone.unidentified > 0) stored.push(`${zone.unidentified} unidentified`);
  return (
    <li className="min-w-0 space-y-1.5 rounded-md border border-control-border bg-muted p-2.5 text-xs">
      <p className="flex items-baseline justify-between gap-2">
        <Link to={`/manager/floor-plan?zone=${encodeURIComponent(zone.code)}`} className="min-w-0 break-words rounded-sm text-[0.8125rem] font-semibold hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {zone.name}
        </Link>
        <span className="shrink-0 text-muted-foreground">{zone.area}</span>
      </p>
      <p className="tabular-nums">{stored.join(' · ')}</p>
      {zone.places.length > SQUARES ? (
        <span aria-hidden="true" className="flex h-3 gap-0.5">
          {(Object.entries(zone.counts) as [PlaceState, number][]).map(([state, count]) => (
            <span key={state} className={cn('min-w-1 rounded-[2px] border border-input', className(state))} style={{ flexGrow: count, flexBasis: 0 }} />
          ))}
        </span>
      ) : (
        <span aria-hidden="true" className="grid grid-cols-[repeat(auto-fit,minmax(0.75rem,1fr))] gap-0.5">
          {zone.places.map((state, index) => (
            <span key={index} className={cn('h-3 rounded-[2px] border border-input', className(state))} />
          ))}
        </span>
      )}
      <p className="tabular-nums text-muted-foreground">
        {zone.places.length} {zone.places.length === 1 ? 'location' : 'locations'}
        {states.map(([state, label]) => (
          <span key={state} className={state === 'over' || state === 'blocked' ? 'font-medium text-foreground' : undefined}>
            {' '}
            · {zone.counts[state]} {label}
          </span>
        ))}
      </p>
      {zone.fullest || zone.exceptions > 0 || zone.tasks > 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
          {zone.fullest ? (
            <span>
              Fullest:{' '}
              <Link to={`/manager/floor-plan?location=${encodeURIComponent(zone.fullest.code)}`} className={`${textLink} font-mono`}>
                {zone.fullest.code}
              </Link>{' '}
              {zone.fullest.text}
            </span>
          ) : null}
          {zone.exceptions > 0 ? (
            <span className="flex items-center gap-1 font-medium">
              <Icon name="alert" className="size-3.5 text-red-700" />
              {zone.exceptions} open {zone.exceptions === 1 ? 'exception' : 'exceptions'}
            </span>
          ) : null}
          {zone.tasks > 0 ? (
            <span>
              {zone.tasks} active {zone.tasks === 1 ? 'task' : 'tasks'}
            </span>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}
