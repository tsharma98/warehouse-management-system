import { locationTypeSchema, type Location, type LocationType } from '@wms/contracts';
import { useState } from 'react';
import { Link } from 'react-router';
import { Badge, ErrorMessage, Loading, PageHeader, Pager } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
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
    <div className="space-y-6">
      <PageHeader
        title="Locations"
        description="Receiving, QC, storage, packing, staging and quarantine locations with their capabilities, unit capacity, weight limit and spatial metadata."
        actions={
          <Button asChild>
            <Link to="/manager/setup/locations/new">New location</Link>
          </Button>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filter locations">
        <Input aria-label="Search locations" placeholder="Search code" value={q} onChange={(e) => filter(setQ)(e.target.value)} />
        <Select aria-label="Zone" value={zoneId} onChange={(e) => filter(setZoneId)(e.target.value)}>
          <option value="">All zones</option>
          {zones.data?.items.map((zone) => (
            <option key={zone.id} value={zone.id}>
              {zone.code} · {zone.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Type" value={type} onChange={(e) => filter(setType)(e.target.value as LocationType | '')}>
          <option value="">All types</option>
          {locationTypeSchema.options.map((option) => (
            <option key={option} value={option}>
              {LOCATION_TYPE_LABELS[option]}
            </option>
          ))}
        </Select>
        <Select aria-label="Status" value={status} onChange={(e) => filter(setStatus)(e.target.value as 'active' | 'inactive' | '')}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="">Active and inactive</option>
        </Select>
      </div>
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
                <TH className="text-right">Units (effective / capacity)</TH>
                <TH className="text-right">Weight (effective / limit)</TH>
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
  return (
    <TR>
      <TD>
        <Link className="font-mono font-medium text-primary underline-offset-4 hover:underline" to={`/manager/setup/locations/${location.id}`}>
          {location.code}
        </Link>
      </TD>
      <TD className="font-mono">{location.zoneCode}</TD>
      <TD>{LOCATION_TYPE_LABELS[location.type]}</TD>
      <TD className="space-x-1 whitespace-nowrap">
        {location.active ? <Badge tone="good">Active</Badge> : <Badge>Inactive</Badge>}
        {location.blocked ? <Badge tone="bad">Blocked</Badge> : null}
      </TD>
      <TD className="font-mono text-xs">{location.capabilities.join(', ') || '—'}</TD>
      <NumTD>
        {load.effectiveUnits} / {location.unitCapacity ?? '∞'}
        {load.pendingIncomingUnits > 0 || load.unidentifiedUnits > 0 ? (
          <span className="block text-xs text-muted-foreground">
            {load.physicalUnits} stored{load.pendingIncomingUnits > 0 ? ` · ${load.pendingIncomingUnits} incoming` : ''}
            {load.unidentifiedUnits > 0 ? ` · ${load.unidentifiedUnits} unidentified` : ''}
          </span>
        ) : null}
      </NumTD>
      <NumTD>
        {load.effectiveWeightG === null && load.effectiveUnits > 0 ? 'unknown' : formatKg(load.effectiveWeightG ?? 0)} /{' '}
        {location.maxWeightG === null ? '∞' : formatKg(location.maxWeightG)}
      </NumTD>
    </TR>
  );
}
