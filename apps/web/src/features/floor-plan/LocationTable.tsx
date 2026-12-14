import type { Location, Task, WarehouseException } from '@wms/contracts';
import { Badge } from '@/components/page';
import { EmptyRow, NumTD, QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { formatKg } from '@/lib/form-values';
import { LOCATION_TYPE_LABELS } from '../setup/data';
import { loadText, utilization } from './load';

/** The floor plan as text: the same places, with both limits in numbers. */
export function LocationTable({ locations, tasks, exceptions, onOpen }: { locations: Location[]; tasks: Map<string, Task[]>; exceptions: Map<string, WarehouseException[]>; onOpen: (code: string) => void }) {
  return (
    <Table aria-label="Locations on the floor plan">
      <THead>
        <TR>
          <TH>Location</TH>
          <TH>Zone</TH>
          <TH>Use</TH>
          <TH>Tighter limit</TH>
          <TH className="text-right">Units / limit</TH>
          <TH className="text-right">Weight / limit</TH>
          <TH className="text-right">On the way</TH>
          <TH className="text-right">Unidentified</TH>
          <TH className="text-right">Tasks</TH>
          <TH className="text-right">Exceptions</TH>
        </TR>
      </THead>
      <TBody>
        {locations.length === 0 ? <EmptyRow colSpan={10}>No locations to show.</EmptyRow> : null}
        {locations.map((location) => (
          <TR key={location.id}>
            <TD>
              <button type="button" onClick={() => onOpen(location.code)} className="whitespace-nowrap rounded-sm font-mono font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {location.code}
              </button>
            </TD>
            <TD className="font-mono">{location.zoneCode}</TD>
            <TD className="whitespace-nowrap">
              {LOCATION_TYPE_LABELS[location.type]}
              {location.blocked ? <Badge tone="warn" className="ml-2">Blocked</Badge> : null}
              {location.active ? null : <Badge className="ml-2">Inactive</Badge>}
            </TD>
            <TD className="whitespace-nowrap tabular-nums">
              {loadText(location)}
              {utilization(location)?.weightUnknown ? <span className="text-muted-foreground"> · weight unknown</span> : null}
            </TD>
            <NumTD className="whitespace-nowrap">
              {location.load.effectiveUnits} / {location.unitCapacity ?? 'no limit'}
            </NumTD>
            <NumTD className="whitespace-nowrap">
              {location.load.effectiveWeightG === null ? 'Unknown' : formatKg(location.load.effectiveWeightG)} / {location.maxWeightG === null ? 'no limit' : formatKg(location.maxWeightG)}
            </NumTD>
            <QtyTD value={location.load.pendingIncomingUnits} />
            <QtyTD value={location.load.unidentifiedUnits} />
            <QtyTD value={tasks.get(location.id)?.length ?? 0} />
            <QtyTD value={exceptions.get(location.id)?.length ?? 0} />
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
