import { Link } from 'react-router';
import { share } from '@/components/meter';
import { Badge, CodeLink, ErrorMessage, Loading, Panel, textLink } from '@/components/page';
import { useAllLocations } from '../floor-plan/data';
import { loadStep, loadText, units } from '../floor-plan/load';
import { useZones } from '../setup/data';

/** Where the identified stock is, by zone, and which places have no room left. */
export function ZoneDistribution({ warehouseId }: { warehouseId: string }) {
  const zones = useZones(warehouseId);
  const locations = useAllLocations(warehouseId);
  const failed = zones.isError ? zones : locations.isError ? locations : null;
  const rows = (zones.data?.items ?? []).map((zone) => {
    const places = (locations.data?.items ?? []).filter((location) => location.zoneId === zone.id);
    return { zone, stored: places.reduce((sum, place) => sum + place.load.physicalUnits, 0), unidentified: places.reduce((sum, place) => sum + place.load.unidentifiedUnits, 0) };
  });
  rows.sort((a, b) => b.stored - a.stored || a.zone.code.localeCompare(b.zone.code));
  const max = Math.max(0, ...rows.map((row) => row.stored));
  const tight = (locations.data?.items ?? []).filter((location) => location.active && (location.blocked || ['near', 'over'].includes(loadStep(location))));
  return (
    <Panel
      title="Where the stock is"
      description="Physical units by zone"
      actions={
        <Link className={`${textLink} text-sm`} to="/manager/floor-plan">
          Floor plan
        </Link>
      }
    >
      {failed ? <ErrorMessage error={failed.error} onRetry={() => void failed.refetch()} /> : null}
      {!failed && (!zones.data || !locations.data) ? <Loading /> : null}
      {!failed && zones.data && locations.data ? (
        <div className="space-y-3 text-[0.8125rem]">
          {rows.length === 0 ? <p className="text-muted-foreground">No zones yet.</p> : null}
          <ul aria-label="Physical units by zone" className="space-y-2">
            {rows.map(({ zone, stored, unidentified }) => (
              <li key={zone.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_8.5rem]">
                <Link to={`/manager/floor-plan?zone=${encodeURIComponent(zone.code)}`} className="truncate rounded-sm font-medium hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {zone.name}
                </Link>
                <span aria-hidden="true" className="h-2 rounded-r bg-chart-available max-sm:order-last max-sm:col-span-2" style={{ width: `${share(stored, max)}%`, minWidth: stored > 0 ? 3 : 0 }} />
                <span className="text-right tabular-nums">
                  <span className="font-medium">{stored}</span>
                  {unidentified > 0 ? <span className="text-amber-800"> + {unidentified} unidentified</span> : null}
                </span>
              </li>
            ))}
          </ul>
          <div className="border-t pt-2.5">
            <p className="font-medium">No or little room</p>
            {tight.length === 0 ? <p className="text-muted-foreground">No location is blocked or above 85% of a limit.</p> : null}
            <ul className="divide-y">
              {tight.slice(0, 5).map((location) => (
                <li key={location.id} className="flex items-center gap-2 py-1.5">
                  <CodeLink to={`/manager/floor-plan?location=${encodeURIComponent(location.code)}`}>{location.code}</CodeLink>
                  {location.blocked ? <Badge tone="warn">Blocked</Badge> : null}
                  <span className="ml-auto tabular-nums">{location.blocked ? units(location.load.physicalUnits) : loadText(location)}</span>
                </li>
              ))}
            </ul>
            {tight.length > 5 ? (
              <Link className={textLink} to="/manager/floor-plan">
                {tight.length - 5} more
              </Link>
            ) : null}
          </div>
          {locations.data.complete ? null : <p className="text-muted-foreground">Only the first {locations.data.items.length} locations are counted.</p>}
        </div>
      ) : null}
    </Panel>
  );
}
