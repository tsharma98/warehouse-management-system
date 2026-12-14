import type { Balance, Location, Task, WarehouseException } from '@wms/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Checkbox } from '@/components/field';
import { Icon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorMessage, Notice } from '@/components/page';
import { ToggleGroup } from '@/components/toggle-group';
import { refreshAfterCommand } from '@/lib/refresh';
import { cn } from '@/lib/utils';
import { LOCATION_TYPE_LABELS, useSkus, useZones, warehouseKey } from '../setup/data';
import { useActiveTasks, useAllLocations, useHeldStock, useOpenExceptions, useProductStock } from './data';
import { buildPlan, type PlanZone } from './layout';
import { loadStep, loadText, units, utilization, zoneTotals, type LoadStep } from './load';
import { LocationDrawer } from './LocationDrawer';
import { LocationTable } from './LocationTable';
import { exceptionsByPlace, tasksByPlace } from './marks';

const COLOURS = [
  { id: 'load', label: 'Utilization' },
  { id: 'held', label: 'Held stock' },
  { id: 'work', label: 'Active work' },
  { id: 'product', label: 'One product' },
] as const;
type Colour = (typeof COLOURS)[number]['id'];

const STEP_CLASS: Record<LoadStep, string> = {
  empty: 'bg-card',
  low: 'bg-load-low',
  medium: 'bg-load-medium',
  high: 'bg-load-high',
  near: 'border-amber-500 bg-amber-100',
  over: 'border-red-500 bg-red-100',
  unknown: 'load-unknown',
};
const MARKED = 'border-chart-available bg-load-medium';
const HELD = 'border-red-400 bg-red-100';

const LEGEND: Record<Colour, readonly (readonly [string, string])[]> = {
  load: [
    [STEP_CLASS.empty, 'Empty'],
    [STEP_CLASS.low, 'Below 25%'],
    [STEP_CLASS.medium, '25 to 49%'],
    [STEP_CLASS.high, '50 to 84%'],
    [STEP_CLASS.near, '85 to 100%'],
    [STEP_CLASS.over, 'Above the limit'],
    [STEP_CLASS.unknown, 'No limit, or load unknown'],
  ],
  held: [
    ['bg-card', 'None'],
    [HELD, 'Held, rejected, damaged, restricted or unidentified goods'],
  ],
  work: [
    ['bg-card', 'No active task'],
    [MARKED, 'Active tasks'],
  ],
  product: [
    ['bg-card', 'Not here'],
    [MARKED, 'Units of the chosen product, in any condition'],
  ],
};

interface Look {
  className: string;
  /** What the tile says in this view. Never colour alone. */
  text: string;
}

const sumByPlace = (balances: Balance[]): Map<string, number> => {
  const sums = new Map<string, number>();
  for (const balance of balances) sums.set(balance.locationId, (sums.get(balance.locationId) ?? 0) + balance.quantity);
  return sums;
};

/**
 * The configured zones and locations as a schematic, with live load, limits, held goods and work.
 * Read-only. Zone, place, colour and product are in the address, so a view can be shared.
 */
export function FloorPlan({ warehouseId, timezone, compact = false }: { warehouseId: string; timezone?: string; /** Beside other panels: no table view. */ compact?: boolean }) {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const colour = COLOURS.find((option) => option.id === params.get('colour'))?.id ?? 'load';
  const skuId = params.get('sku') ?? '';
  const asTable = !compact && params.get('view') === 'table';
  const showInactive = params.get('inactive') === 'true';
  const set = (values: Record<string, string | null>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [name, value] of Object.entries(values)) {
          if (value) next.set(name, value);
          else next.delete(name);
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );

  const zones = useZones(warehouseId);
  const locations = useAllLocations(warehouseId);
  const tasks = useActiveTasks(warehouseId);
  const exceptions = useOpenExceptions(warehouseId);
  const held = useHeldStock(warehouseId, colour === 'held');
  const product = useProductStock(warehouseId, colour === 'product' && skuId ? skuId : undefined);
  const skus = useSkus(warehouseId, { limit: 200, offset: 0 });

  if (zones.isError || locations.isError) {
    return (
      <ErrorMessage
        error={zones.error ?? locations.error}
        onRetry={() => {
          if (zones.isError) void zones.refetch();
          if (locations.isError) void locations.refetch();
        }}
      />
    );
  }
  if (!zones.data || !locations.data) return <PlanSkeleton />;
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
        Add a zone, then its locations. The plan draws itself from them.
      </EmptyState>
    );
  }

  const zone = zones.data.items.find((item) => item.code === params.get('zone'));
  const inactive = locations.data.items.filter((location) => !location.active).length;
  const shown = locations.data.items.filter((location) => (showInactive || location.active) && (!zone || location.zoneId === zone.id));
  const plan = buildPlan(zone ? [zone] : zones.data.items, shown);
  const areas = plan.areas.filter((area) => area.zones.length > 0);
  const work = tasksByPlace(tasks.data?.items ?? []);
  const problems = exceptionsByPlace(exceptions.data?.items ?? [], locations.data.items, tasks.data?.items ?? []);
  const heldUnits = sumByPlace(held.data?.items ?? []);
  const productUnits = sumByPlace(product.data?.items ?? []);
  const selected = locations.data.items.find((location) => location.code === params.get('location'));
  const sku = skus.data?.items.find((item) => item.id === skuId);

  function look(location: Location): Look {
    if (colour === 'held') {
      if (!held.data) return { className: 'bg-card', text: held.isError ? 'Unavailable' : '…' };
      const restricted = heldUnits.get(location.id) ?? 0;
      const unidentified = location.load.unidentifiedUnits;
      return { className: restricted + unidentified > 0 ? HELD : 'bg-card', text: [restricted ? `${restricted} held` : null, unidentified ? `${unidentified} unidentified` : null].filter(Boolean).join(', ') || 'None held' };
    }
    if (colour === 'work') {
      const count = work.at.get(location.id)?.length ?? 0;
      return { className: count ? MARKED : 'bg-card', text: tasks.isError ? 'Unavailable' : count ? `${count} active ${count === 1 ? 'task' : 'tasks'}` : 'No active task' };
    }
    if (colour === 'product') {
      const count = productUnits.get(location.id) ?? 0;
      if (!skuId) return { className: 'bg-card', text: 'Choose a product' };
      if (!product.data) return { className: 'bg-card', text: product.isError ? 'Unavailable' : '…' };
      return { className: count ? MARKED : 'bg-card', text: count ? units(count) : 'Not here' };
    }
    return { className: STEP_CLASS[loadStep(location)], text: loadText(location) };
  }

  const extra = colour === 'held' ? held : colour === 'product' && skuId ? product : undefined;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup label="Colour the plan by" options={COLOURS} value={colour} onChange={(value) => set({ colour: value === 'load' ? null : value })} />
        {colour === 'product' ? (
          <Select aria-label="Product" className="w-full sm:h-8 sm:w-60" value={skuId} onChange={(event) => set({ sku: event.target.value })}>
            <option value="">Choose a product…</option>
            {skus.data?.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.code} · {item.name}
              </option>
            ))}
          </Select>
        ) : null}
        {zone ? (
          <Button type="button" size="sm" variant="outline" onClick={() => set({ zone: null })}>
            <Icon name="arrowLeft" />
            All zones
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {compact ? null : <ToggleGroup label="Show as" options={[{ id: 'plan', label: 'Plan' }, { id: 'table', label: 'Table' }]} value={asTable ? 'table' : 'plan'} onChange={(value) => set({ view: value === 'table' ? 'table' : null })} />}
          <Button type="button" size="sm" variant="ghost" onClick={() => void refreshAfterCommand(client, warehouseKey(warehouseId))}>
            <Icon name="refresh" />
            Refresh
          </Button>
        </div>
      </div>

      {extra?.isError ? <ErrorMessage error={extra.error} onRetry={() => void extra.refetch()} /> : null}
      {colour === 'product' && product.data && sku ? (
        <p role="status" className="text-sm">
          <span className="font-semibold tabular-nums">{units(product.data.items.reduce((sum, balance) => sum + balance.quantity, 0))}</span> of <span className="font-mono">{sku.code}</span> in {productUnits.size} {productUnits.size === 1 ? 'location' : 'locations'}.
          {zone ? ' Only this zone is shown.' : ''}
        </p>
      ) : null}
      {tasks.isError || exceptions.isError ? (
        <Notice tone="warn" role="status">
          <p>{tasks.isError && exceptions.isError ? 'Tasks and exceptions are' : tasks.isError ? 'Tasks are' : 'Exceptions are'} unavailable right now, so their marks may be missing.</p>
        </Notice>
      ) : null}
      {!locations.data.complete || tasks.data?.complete === false || exceptions.data?.complete === false || extra?.data?.complete === false ? (
        <Notice tone="warn" role="status">
          <p>This warehouse has more records than this view reads. Places, marks or quantities can be missing; use the lists for exact figures.</p>
        </Notice>
      ) : null}

      {asTable ? (
        <LocationTable locations={plan.areas.flatMap((area) => area.zones.flatMap((entry) => entry.aisles.flatMap((aisle) => aisle.locations)))} tasks={work.at} exceptions={problems.at} onOpen={(code) => set({ location: code })} />
      ) : (
        <PlanGrid single={Boolean(zone)}>
          {areas.map((area) => (
            <div key={area.id} className={cn('min-w-0', areas.length === 1 ? 'col-span-full' : area.id === 'storage' ? 'md:col-span-2' : undefined)}>
              <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{area.label}</h3>
              <div className={cn('grid gap-3', area.id === 'storage' && !zone && !compact && 'xl:grid-cols-2 xl:[&>:last-child:nth-child(odd)]:col-span-2')}>
                {area.zones.map((entry) => (
                  <ZoneBox key={entry.zone.id} entry={entry} onSelect={zone ? undefined : () => set({ zone: entry.zone.code })}>
                    {entry.aisles.map((aisle) => (
                      <div key={aisle.name ?? ''}>
                        <p className="mb-1 text-[0.6875rem] text-muted-foreground">{aisle.name === null ? 'No aisle recorded' : `Aisle ${aisle.name}`}</p>
                        <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-1.5">
                          {aisle.locations.map((location) => (
                            <li key={location.id}>
                              <Tile location={location} look={look(location)} tasks={work.at.get(location.id)} exceptions={problems.at.get(location.id)} first={location === entry.aisles[0]!.locations[0]} onOpen={() => set({ location: location.code })} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </ZoneBox>
                ))}
              </div>
            </div>
          ))}
        </PlanGrid>
      )}
      {shown.length === 0 && zone ? <p className="text-sm text-muted-foreground">No active location in this zone.</p> : null}

      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 text-xs text-muted-foreground">
        {asTable ? null : <Legend colour={colour} />}
        <div className="space-y-1">
          <p className="font-medium text-foreground">Schematic: arranged by zone, aisle and rack. Not a measured drawing.</p>
          {work.elsewhere.length > 0 ? (
            <p>
              {work.elsewhere.length} active {work.elsewhere.length === 1 ? 'task has' : 'tasks have'} no recorded place (packing and dispatch).{' '}
              <Link className="font-medium text-primary hover:underline" to="/manager/tasks">
                Tasks
              </Link>
            </p>
          ) : null}
          {problems.elsewhere.length > 0 ? (
            <p>
              {problems.elsewhere.length} open {problems.elsewhere.length === 1 ? 'exception has' : 'exceptions have'} no recorded place.{' '}
              <Link className="font-medium text-primary hover:underline" to="/manager/exceptions">
                Exceptions
              </Link>
            </p>
          ) : null}
          {plan.empty.length > 0 && !zone ? <p>Zones without an active location: {plan.empty.map((item) => item.name).join(', ')}.</p> : null}
        </div>
      </div>
      {inactive > 0 ? <Checkbox id="plan-inactive" label={`Show ${inactive} inactive ${inactive === 1 ? 'location' : 'locations'}`} checked={showInactive} onChange={(checked) => set({ inactive: checked ? 'true' : null })} /> : null}

      {selected ? (
        <LocationDrawer
          key={selected.id}
          warehouseId={warehouseId}
          timezone={timezone}
          location={selected}
          zoneName={zones.data.items.find((item) => item.id === selected.zoneId)?.name ?? selected.zoneCode}
          tasks={work.at.get(selected.id) ?? []}
          exceptions={problems.at.get(selected.id) ?? []}
          marksKnown={tasks.isSuccess && exceptions.isSuccess}
          onClose={() => set({ location: null })}
        />
      ) : null}
    </div>
  );
}

const ARROWS: Record<string, readonly [x: number, y: number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

/** Arrow keys move to the nearest tile in that direction; Tab enters each zone once. */
function PlanGrid({ single, children }: { single: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const direction = ARROWS[event.key];
    const from = (event.target as HTMLElement).closest<HTMLElement>('[data-tile]');
    if (!direction || !from || !ref.current) return;
    event.preventDefault();
    const start = from.getBoundingClientRect();
    let best: { tile: HTMLElement; distance: number } | undefined;
    for (const tile of ref.current.querySelectorAll<HTMLElement>('[data-tile]')) {
      const box = tile.getBoundingClientRect();
      const dx = box.x - start.x;
      const dy = box.y - start.y;
      const along = dx * direction[0] + dy * direction[1];
      if (tile === from || along < 4) continue;
      const distance = along + 4 * Math.abs(dx * direction[1] + dy * direction[0]);
      if (!best || distance < best.distance) best = { tile, distance };
    }
    best?.tile.focus();
  }
  return (
    <div ref={ref} role="group" aria-label="Floor plan" onKeyDown={onKeyDown} className={cn('grid items-start gap-3', !single && 'md:grid-cols-4')}>
      {children}
    </div>
  );
}

function ZoneBox({ entry, onSelect, children }: { entry: PlanZone; onSelect?: () => void; children: ReactNode }) {
  const totals = zoneTotals(entry.locations);
  return (
    <section aria-label={`Zone ${entry.zone.name}`} className="min-w-0 space-y-2 rounded-md border border-input bg-muted p-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h4 className="min-w-0 text-[0.8125rem] font-semibold">
          {onSelect ? (
            <button type="button" onClick={onSelect} className="max-w-full truncate rounded-sm text-left hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Show only zone ${entry.zone.name}`}>
              {entry.zone.name}
            </button>
          ) : (
            entry.zone.name
          )}
        </h4>
        <p className="text-xs tabular-nums text-muted-foreground">
          {totals.limit > 0 ? `${totals.used} / ${totals.limit} units` : null}
          {totals.withoutLimit > 0 ? `${totals.limit > 0 ? ' · ' : ''}${totals.withoutLimit} without a unit limit` : null}
          {totals.blocked > 0 ? ` · ${totals.blocked} blocked` : null}
        </p>
      </div>
      {children}
    </section>
  );
}

function Tile({ location, look, tasks, exceptions, first, onOpen }: { location: Location; look: Look; tasks?: Task[]; exceptions?: WarehouseException[]; first: boolean; onOpen: () => void }) {
  const place = [location.spatial.rack ? `rack ${location.spatial.rack}` : null, location.spatial.level ? `level ${location.spatial.level}` : null].filter(Boolean).join(', ');
  const used = utilization(location);
  const state = [location.active ? null : 'inactive', location.blocked ? 'blocked' : null].filter(Boolean).join(', ');
  const sentence = [
    `${location.code}, ${LOCATION_TYPE_LABELS[location.type].toLowerCase()}`,
    state || null,
    look.text,
    `${units(location.load.physicalUnits)} stored`,
    location.load.pendingIncomingUnits ? `${location.load.pendingIncomingUnits} on the way` : null,
    location.load.unidentifiedUnits ? `${location.load.unidentifiedUnits} unidentified` : null,
    used?.weightUnknown ? 'weight unknown' : null,
    tasks ? `${tasks.length} active ${tasks.length === 1 ? 'task' : 'tasks'}` : null,
    exceptions ? `${exceptions.length} open ${exceptions.length === 1 ? 'exception' : 'exceptions'}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <button
      type="button"
      data-tile={location.code}
      tabIndex={first ? 0 : -1}
      aria-label={sentence}
      onClick={onOpen}
      className={cn(
        'flex min-h-18 w-full flex-col justify-between gap-1 rounded-md border border-input px-2 py-1.5 text-left text-foreground transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        location.blocked ? 'load-blocked' : look.className,
        !location.active && 'border-dashed opacity-70',
      )}
    >
      <span className="flex w-full items-start justify-between gap-1">
        <span className="min-w-0 break-all font-mono text-xs font-semibold">{location.code}</span>
        <span className="flex shrink-0 gap-1">
          {exceptions ? <Icon name="alert" className="size-4 text-red-700" /> : null}
          {tasks ? <span className="rounded-full bg-primary px-1.5 text-[0.6875rem] font-semibold leading-4 tabular-nums text-primary-foreground">{tasks.length}</span> : null}
        </span>
      </span>
      <span className="text-xs leading-4">
        <span className="block font-medium tabular-nums">
          {location.blocked ? <span className="font-semibold">Blocked · </span> : null}
          {look.text}
          {used?.weightUnknown ? <span className="font-normal"> · weight unknown</span> : null}
        </span>
        <span className="block text-[0.6875rem] text-secondary-foreground">{location.type === 'STORAGE' ? place || 'Storage' : LOCATION_TYPE_LABELS[location.type]}</span>
      </span>
    </button>
  );
}

function Legend({ colour }: { colour: Colour }) {
  return (
    <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-1.5">
      {[...LEGEND[colour], ['load-blocked', 'Blocked: takes no new goods'] as const].map(([className, label]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('size-3.5 rounded-[3px] border border-input', className)} />
          {label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <Icon name="alert" className="size-3.5 text-red-700" />
        Open exception
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className="rounded-full bg-primary px-1.5 text-[0.625rem] font-semibold leading-3.5 text-primary-foreground">
          2
        </span>
        Active tasks
      </li>
    </ul>
  );
}

/** Same shape as the plan, so the page does not jump. */
function PlanSkeleton() {
  return (
    <div role="status" aria-label="Loading the floor plan" className="grid gap-3 md:grid-cols-4">
      <span className="sr-only">Loading…</span>
      {[2, 4, 2].map((tiles, index) => (
        <div key={index} aria-hidden="true" className={cn('grid grid-cols-2 gap-1.5 rounded-md border bg-muted p-2.5', index === 1 && 'md:col-span-2 md:grid-cols-4')}>
          {Array.from({ length: tiles }, (_, tile) => (
            <div key={tile} className="h-18 rounded-md bg-secondary motion-safe:animate-pulse" />
          ))}
        </div>
      ))}
    </div>
  );
}
