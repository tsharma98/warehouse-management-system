import { auditListSchema } from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, ErrorMessage, Loading, PageHeader, Pager } from '@/components/page';
import { Select } from '@/components/ui/select';
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { apiRequest } from '@/lib/api';
import { queryString, warehouseKey, warehousePath } from '../setup/data';
import { formatDateTime } from '../tasks/data';

const PAGE = 50;
const ENTITY_TYPES = ['adjustment', 'commitment', 'exception', 'inbound_order', 'inventory_balance', 'location', 'order', 'package', 'sku', 'task', 'warehouse', 'zone'];
const readable = (value: string) => value.replaceAll(/[_.-]/g, ' ');

/** Who changed what, when, through which command and why (INV-14). Read-only; the history is append-only. */
export function AuditPage({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const [entityType, setEntityType] = useState('');
  const [offset, setOffset] = useState(0);
  const filters = { entityType: entityType || undefined, limit: PAGE, offset };
  const audit = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'audit', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/audit${queryString(filters)}`, { schema: auditListSchema }),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Audit trail" description="Every recorded change, newest first. Stock quantities are explained movement by movement under Inventory." />
      <Select aria-label="Record type" className="w-56" value={entityType} onChange={(e) => { setEntityType(e.target.value); setOffset(0); }}>
        <option value="">All records</option>
        {ENTITY_TYPES.map((type) => (
          <option key={type} value={type}>
            {readable(type)}
          </option>
        ))}
      </Select>
      {audit.isPending ? <Loading /> : null}
      {audit.isError ? <ErrorMessage error={audit.error} onRetry={() => void audit.refetch()} /> : null}
      {audit.data ? (
        <>
          <Table aria-label="Audit trail">
            <THead>
              <TR>
                <TH>Time</TH>
                <TH>Change</TH>
                <TH>By</TH>
                <TH>Reason</TH>
                <TH>Details</TH>
              </TR>
            </THead>
            <TBody>
              {audit.data.items.length === 0 ? <EmptyRow colSpan={5}>No changes recorded.</EmptyRow> : null}
              {audit.data.items.map((event) => (
                <TR key={event.id}>
                  <TD className="whitespace-nowrap">{formatDateTime(event.createdAt, timezone)}</TD>
                  <TD>
                    <span className="font-medium">{readable(event.action)}</span> {event.outcome === 'HELD' ? <Badge tone="warn">Held</Badge> : null}
                    <span className="block font-mono text-xs text-muted-foreground">{event.command}</span>
                  </TD>
                  <TD>{event.actor.displayName}</TD>
                  <TD className="max-w-64">{event.reason ?? '—'}</TD>
                  <TD className="max-w-md">
                    <details>
                      <summary className="cursor-pointer text-sm">Before and after</summary>
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify({ record: event.entityId, before: event.before, after: event.after }, null, 2)}</pre>
                    </details>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pager limit={PAGE} offset={offset} total={audit.data.page.total} onChange={setOffset} />
        </>
      ) : null}
    </div>
  );
}
