import { locationTypeSchema, type Location, type LocationType } from '@wms/contracts';
import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Meter, utilizationTone } from '@/components/meter';
import { Badge, CodeLink, ErrorMessage, Loading, PageHeader, Pager, Toolbar } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { formatKg } from '@/lib/form-values';
import { LOCATION_TYPE_LABELS, useLocations, useZones } from './data';

const PAGE = 50;

export function LocationsPage({ warehouseId }: { warehouseId: string }) {
  const zones = useZones(warehouseId);
  const [zoneId, setZoneId] = useState('');
  const [type, setType] = useState<LocationType | ''>('');
  const [status, setStatus] = useState<'active' | 'inactive' | ''>('active');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const locations = useLocations(warehouseId, {
    zoneId: zoneId || undefined,
    type: type || undefined,
    active: status === '' ? undefined : status === 'active',
    q: q.trim() || undefined,
    limit: PAGE,
    offset,
  });
  const filter = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setOffset(0);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Locations"
        description="Where goods can be, what each place supports and how full it is. Load includes stock already directed there."
        actions={
          <Button asChild>
            <Link to="/manager/setup/locations/new">
              <Icon name="plus" />
              New location
            </Link>
          </Button>
        }
      />
      <Toolbar label="Filter locations">
        <Input aria-label="Search locations" placeholder="Search code" className="sm:w-56" value={q} onChange={(e) => filter(setQ)(e.target.value)} />
        <Select aria-label="Zone" className="sm:w-56" value={zoneId} onChange={(e) => filter(setZoneId)(e.target.value)}>
          <option value="">All zones</option>
          {zones.data?.items.map((zone) => (
            <option key={zone.id} value={zone.id}>
              {zone.code} · {zone.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Type" className="sm:w-40" value={type} onChange={(e) => filter(setType)(e.target.value as LocationType | '')}>
          <option value="">All types</option>
          {locationTypeSchema.options.map((option) => (
            <option key={option} value={option}>
              {LOCATION_TYPE_LABELS[option]}
            </option>
          ))}
        </Select>
        <Select aria-label="Status" className="sm:w-48" value={status} onChange={(e) => filter(setStatus)(e.target.value as 'active' | 'inactive' | '')}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="">Active and inactive</option>
        </Select>
      </Toolbar>
      {locations.isPending ? <Loading /> : null}
      {locations.isError ? <ErrorMessage error={locations.error} onRetry={() => void locations.refetch()} /> : null}
      {locations.data ? (
        <>
          <Table aria-label="Locations">
            <THead>
              <TR>
                <TH>Code</TH>
                <TH>Zone</TH>
                <TH>Type</TH>
                <TH>Status</TH>
                <TH>Capabilities</TH>
                <TH>Units / capacity</TH>
                <TH>Weight / limit</TH>
              </TR>
            </THead>
            <TBody>
              {locations.data.items.length === 0 ? <EmptyRow colSpan={7}>No locations match.</EmptyRow> : null}
              {locations.data.items.map((location) => (
                <LocationRow key={location.id} location={location} />
              ))}
            </TBody>
          </Table>
          <Pager limit={PAGE} offset={offset} total={locations.data.page.total} onChange={setOffset} />
        </>
      ) : null}
    </div>
  );
}

function LocationRow({ location }: { location: Location }) {
  const { load } = location;
  const weightUnknown = load.effectiveWeightG === null && load.effectiveUnits > 0;
  return (
    <TR>
      <TD>
        <CodeLink to={`/manager/setup/locations/${location.id}`}>{location.code}</CodeLink>
      </TD>
      <TD className="font-mono">{location.zoneCode}</TD>
      <TD>{LOCATION_TYPE_LABELS[location.type]}</TD>
      <TD className="space-x-1 whitespace-nowrap">
        {location.active ? <Badge dot tone="good">Active</Badge> : <Badge>Inactive</Badge>}
        {location.blocked ? <Badge tone="bad">Blocked</Badge> : null}
      </TD>
      <TD className="font-mono text-xs">{location.capabilities.join(', ') || '—'}</TD>
      <TD className="min-w-40">
        <span className="tabular-nums">
          {load.effectiveUnits} / {location.unitCapacity ?? <span className="text-muted-foreground">no limit</span>}
        </span>
        {location.unitCapacity !== null ? (
          <Meter className="mt-1 max-w-40" value={load.effectiveUnits} total={location.unitCapacity} tone={utilizationTone(load.effectiveUnits, location.unitCapacity)} label={`${load.effectiveUnits} of ${location.unitCapacity} units used`} />
        ) : null}
        {load.pendingIncomingUnits > 0 || load.unidentifiedUnits > 0 ? (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {load.physicalUnits} stored{load.pendingIncomingUnits > 0 ? ` · ${load.pendingIncomingUnits} incoming` : ''}
            {load.unidentifiedUnits > 0 ? ` · ${load.unidentifiedUnits} unidentified` : ''}
          </span>
        ) : null}
      </TD>
      <TD className="min-w-40">
        <span className="tabular-nums">
          {weightUnknown ? <span className="text-amber-800">Unknown</span> : formatKg(load.effectiveWeightG ?? 0)} / {location.maxWeightG === null ? <span className="text-muted-foreground">no limit</span> : formatKg(location.maxWeightG)}
        </span>
        {location.maxWeightG !== null && !weightUnknown ? (
          <Meter className="mt-1 max-w-40" value={load.effectiveWeightG ?? 0} total={location.maxWeightG} tone={utilizationTone(load.effectiveWeightG ?? 0, location.maxWeightG)} label={`${formatKg(load.effectiveWeightG ?? 0)} of ${formatKg(location.maxWeightG)} used`} />
        ) : null}
      </TD>
    </TR>
  );
}
