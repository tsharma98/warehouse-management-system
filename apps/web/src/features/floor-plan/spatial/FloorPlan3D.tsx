import type { Location, Task, WarehouseException, Zone } from '@wms/contracts';
import { useMemo } from 'react';
import { Icon } from '@/components/icons';
import { textLink } from '@/components/page';
import { cn } from '@/lib/utils';
import { LOCATION_TYPE_LABELS } from '../../setup/data';
import { LocationDetails } from '../LocationDrawer';
import { appearance, locationSentence, MODE_LEGEND, type Mode, type ModeInput } from '../view-modes';
import { buildSpatialLayout } from './layout3d';
import { FILL_HEX, FLAT, STRUCTURE } from './palette';
import { SpatialView } from './SpatialView';
import type { SlotLook } from './WarehouseScene';

interface Props {
  warehouseId: string;
  timezone?: string;
  /** The zones shown: all, or the chosen one. */
  zones: Zone[];
  allZones: Zone[];
  /** The locations shown, after the zone and inactive filters of the page. */
  locations: Location[];
  mode: Mode;
  modeInput: ModeInput;
  tasksAt: Map<string, Task[]>;
  exceptionsAt: Map<string, WarehouseException[]>;
  marksKnown: boolean;
  selected: Location | undefined;
  onSelect: (code: string | null) => void;
  onZone: (code: string) => void;
  onFallback: (view: 'plan' | 'table') => void;
}

/** What decides the geometry: the configuration, not the live figures. */
const shape = (zones: Zone[], locations: Location[]): string =>
  [...zones.map((zone) => `${zone.id}:${zone.code}:${zone.name}`), ...locations.map(({ id, zoneId, code, type, spatial }) => `${id}:${zoneId}:${code}:${type}:${spatial.aisle}:${spatial.rack}:${spatial.level}`)].join('|');

/**
 * The floor plan in 3D. Geometry comes from the configuration (`layout3d`), state from the
 * floor plan's views (`view-modes`), and only `WarehouseScene` draws. Figures refresh without
 * moving the camera; another zone or another configuration starts from the home view.
 */
export function FloorPlan3D({ warehouseId, timezone, zones, allZones, locations, mode, modeInput, tasksAt, exceptionsAt, marksKnown, selected, onSelect, onZone, onFallback }: Props) {
  const key = shape(zones, locations);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => buildSpatialLayout(zones, locations), [key]);
  // The slots keep the configuration; the figures are those of this render.
  const current = new Map(locations.map((location) => [location.id, location]));
  const live = layout.slots.map((slot) => current.get(slot.location.id) ?? slot.location);

  const computed = live.map((location): SlotLook => {
    const seen = appearance(location, modeInput);
    return { color: FILL_HEX[seen.fill], flat: FLAT.has(seen.fill), blocked: location.blocked, inactive: !location.active, exception: Boolean(exceptionsAt.get(location.id)?.length), tasks: Boolean(tasksAt.get(location.id)?.length) };
  });
  const lookKey = computed.map((look) => `${look.color}${+look.flat}${+look.blocked}${+look.inactive}${+look.exception}${+look.tasks}`).join('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const looks = useMemo(() => computed, [lookKey, layout]);
  const sentences = live.map((location) => locationSentence(location, appearance(location, modeInput), tasksAt.get(location.id), exceptionsAt.get(location.id)));

  const index = selected ? layout.slots.findIndex((slot) => slot.location.id === selected.id) : -1;
  const zoneName = (location: Location) => allZones.find((zone) => zone.id === location.zoneId)?.name ?? location.zoneCode;

  return (
    <SpatialView
      layout={layout}
      looks={looks}
      sentences={sentences}
      selected={index < 0 ? null : index}
      onSelect={(slot) => onSelect(slot === null ? null : (layout.slots[slot]?.location.code ?? null))}
      onFallback={onFallback}
      legend={<Legend mode={mode} />}
      aside={
        selected ? (
          <div>
            <div className="sticky top-0 z-10 flex items-start justify-between gap-2 border-b bg-card px-4 py-3">
              <div className="min-w-0">
                <h3 className="font-mono text-base font-semibold">{selected.code}</h3>
                <p className="text-[0.8125rem] text-muted-foreground">
                  {LOCATION_TYPE_LABELS[selected.type]} · {zoneName(selected)}
                </p>
              </div>
              <button type="button" aria-label="Clear the selection" onClick={() => onSelect(null)} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Icon name="close" />
              </button>
            </div>
            <LocationDetails key={selected.id} warehouseId={warehouseId} timezone={timezone} location={selected} zoneName={zoneName(selected)} tasks={tasksAt.get(selected.id) ?? []} exceptions={exceptionsAt.get(selected.id) ?? []} marksKnown={marksKnown} className="px-4 py-4" />
          </div>
        ) : (
          <Overview layout={layout} zones={zones} single={zones.length === 1 && allZones.length > 1} onZone={onZone} />
        )
      }
    />
  );
}

/** Without a selection: what is in the picture, and a way to one zone. */
function Overview({ layout, zones, single, onZone }: { layout: ReturnType<typeof buildSpatialLayout>; zones: Zone[]; single: boolean; onZone: (code: string) => void }) {
  const count = (zone: Zone) => layout.slots.filter((slot) => slot.zoneId === zone.id).length;
  return (
    <div className="space-y-3 px-4 py-3.5 text-[0.8125rem]">
      <div>
        <h3 className="text-sm font-semibold">Select a location</h3>
        <p className="text-muted-foreground">Its limits, stock, open exceptions and active work appear here, with the links to change them.</p>
      </div>
      <p data-figure>
        <span className="font-semibold">{layout.slots.length}</span> {layout.slots.length === 1 ? 'location' : 'locations'} in <span className="font-semibold">{zones.length}</span> {zones.length === 1 ? 'zone' : 'zones'} shown.
      </p>
      {single ? null : (
        <ul aria-label="Zones in the picture" className="divide-y border-t">
          {zones.map((zone) => (
            <li key={zone.id} className="flex items-center justify-between gap-2 py-1.5">
              <button type="button" className={cn(textLink, 'min-w-0 truncate text-left')} onClick={() => onZone(zone.code)} aria-label={`Show only zone ${zone.name}`}>
                {zone.name}
              </button>
              <span data-figure className="shrink-0 text-muted-foreground">
                {count(zone)} {count(zone) === 1 ? 'location' : 'locations'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const swatch = (color: string, flat = false) => <span aria-hidden="true" className={cn('inline-block w-3.5 rounded-[2px] border border-black/15', flat ? 'h-1.5' : 'h-3.5')} style={{ background: color }} />;

/** The same meanings as the 2D legend, with the shapes of the 3D marks. */
function Legend({ mode }: { mode: Mode }) {
  return (
    <div className="space-y-1.5 text-xs text-muted-foreground">
      <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-1.5">
        {MODE_LEGEND[mode].map(([fill, label]) => (
          <li key={label} className="flex items-center gap-1.5">
            {swatch(FILL_HEX[fill], FLAT.has(fill))}
            {label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="relative inline-block size-3.5 overflow-hidden rounded-[2px]" style={{ background: STRUCTURE.blocked }}>
            <span className="absolute left-[-20%] top-1/2 h-[3px] w-[140%] -rotate-[24deg]" style={{ background: STRUCTURE.barrier }} />
          </span>
          Blocked: takes no new goods (a bar across the bay)
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block size-2.5 rotate-45" style={{ background: STRUCTURE.exception }} />
          Open exception
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block size-3 rounded-full" style={{ background: STRUCTURE.task }} />
          Active tasks
        </li>
        <li className="flex items-center gap-1.5">{swatch(FILL_HEX.empty, true)} A flat plate: nothing of this view there</li>
      </ul>
      <p className="font-medium text-foreground">Illustrative schematic: arranged by flow, zone, aisle, rack and level. Not a measured floor plan. Faded places are inactive.</p>
    </div>
  );
}
