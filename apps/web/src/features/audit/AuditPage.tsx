import { auditListSchema, type AuditEvent } from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Icon } from '@/components/icons';
import { Badge, ErrorMessage, Loading, PageHeader, Pager, Toolbar } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { EmptyRow, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { apiRequest } from '@/lib/api';
import { humanize } from '@/lib/labels';
import { useInboundOrders } from '../inbound/data';
import { useOrder, useOrders } from '../orders/data';
import { queryString, useLocations, useSkus, useZones, warehouseKey, warehousePath } from '../setup/data';
import { formatDateTime, useAssignees } from '../tasks/data';
import { actionLabel, fieldChanges, recordName, type ChangeContext, type FieldChange } from './changes';

const PAGE = 50;
const SHOWN = 4;
const ALL = { limit: 200, offset: 0 };
const ENTITY_LABELS: Record<string, string> = {
  adjustment: 'Adjustment',
  commitment: 'Stock commitment',
  exception: 'Exception',
  inbound_order: 'Inbound expectation',
  inventory_balance: 'Stock balance',
  location: 'Location',
  order: 'Order',
  package: 'Package',
  sku: 'SKU',
  task: 'Task',
  warehouse: 'Warehouse settings',
  zone: 'Zone',
};
const entityLabel = (type: string) => ENTITY_LABELS[type] ?? humanize(type);

/** Codes for the ids inside audit records. Ids beyond these lists stay visible as short ids. */
function useNames(warehouseId: string, orderId: string | undefined): ReadonlyMap<string, string> {
  const skus = useSkus(warehouseId, ALL).data;
  const locations = useLocations(warehouseId, ALL).data;
  const zones = useZones(warehouseId).data;
  const people = useAssignees(warehouseId).data;
  const orders = useOrders(warehouseId, ALL).data;
  const inbound = useInboundOrders(warehouseId, ALL).data;
  // The history of one order is reached from its page, so its code is shown however old it is.
  const order = useOrder(warehouseId, orderId).data;
  return useMemo(
    () =>
      new Map([
        ...[skus, locations, zones, orders, inbound].flatMap((list) => (list?.items ?? []).map((item) => [item.id, item.code] as const)),
        ...(order ? [[order.id, order.code] as const] : []),
        ...(people?.items ?? []).map((person) => [person.userId, person.displayName] as const),
      ]),
    [skus, locations, zones, people, orders, inbound, order],
  );
}

/** Who changed what, when, through which command and why (INV-14). Read-only; the history is append-only. */
export function AuditPage({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const [search, setSearch] = useSearchParams();
  const entityType = search.get('entityType') ?? '';
  const entityId = search.get('entityId') ?? '';
  const [offset, setOffset] = useState(0);
  const filters = { entityType: entityType || undefined, entityId: entityId || undefined, limit: PAGE, offset };
  const audit = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'audit', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/audit${queryString(filters)}`, { schema: auditListSchema }),
    placeholderData: keepPreviousData,
  });
  const context: ChangeContext = { names: useNames(warehouseId, entityType === 'order' && entityId ? entityId : undefined), timezone };
  const filter = (next: Record<string, string>) => {
    setSearch(next, { replace: true });
    setOffset(0);
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Audit trail" description="Every recorded change, newest first. Records cannot be edited or deleted." />
      <Toolbar label="Filter audit trail">
        <Select aria-label="Record type" className="sm:w-56" value={entityType} onChange={(event) => filter(event.target.value ? { entityType: event.target.value } : {})}>
          <option value="">All records</option>
          {Object.entries(ENTITY_LABELS).map(([type, label]) => (
            <option key={type} value={type}>
              {label}
            </option>
          ))}
        </Select>
        {entityId ? (
          <span className="flex items-center gap-2 text-sm">
            Only <span className="font-mono font-medium">{context.names.get(entityId) ?? `${entityId.slice(0, 8)}…`}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => filter(entityType ? { entityType } : {})}>
              <Icon name="close" />
              Show all
            </Button>
          </span>
        ) : null}
      </Toolbar>
      {audit.isPending ? <Loading /> : null}
      {audit.isError ? <ErrorMessage error={audit.error} onRetry={() => void audit.refetch()} /> : null}
      {audit.data ? (
        <>
          <Table aria-label="Audit trail">
            <THead>
              <TR>
                <TH>Time</TH>
                <TH>Change</TH>
                <TH>Record</TH>
                <TH>What changed</TH>
                <TH>Reason</TH>
                <TH>By</TH>
              </TR>
            </THead>
            <TBody>
              {audit.data.items.length === 0 ? <EmptyRow colSpan={6}>No changes recorded.</EmptyRow> : null}
              {audit.data.items.map((event) => (
                <TR key={event.id}>
                  <TD className="whitespace-nowrap tabular-nums">{formatDateTime(event.createdAt, timezone)}</TD>
                  <TD className="min-w-40">
                    <span className="font-medium">{actionLabel(event.action)}</span> {event.outcome === 'HELD' ? <Badge tone="warn">Held</Badge> : null}
                  </TD>
                  <TD className="whitespace-nowrap">
                    <span className="block text-xs text-muted-foreground">{entityLabel(event.entityType)}</span>
                    <span className="font-mono">{recordName(event, context)}</span>
                  </TD>
                  <TD className="min-w-72 max-w-lg">
                    <Changes event={event} context={context} />
                  </TD>
                  <TD className="min-w-40 max-w-64 break-words">{event.reason ?? '—'}</TD>
                  <TD className="whitespace-nowrap">{event.actor.displayName}</TD>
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

function Changes({ event, context }: { event: AuditEvent; context: ChangeContext }) {
  const changes = fieldChanges(event, context);
  const rest = changes.slice(SHOWN);
  return (
    <div className="space-y-1.5">
      {changes.length === 0 ? <p className="text-muted-foreground">No readable field change</p> : <ChangeList changes={changes.slice(0, SHOWN)} />}
      {rest.length > 0 ? (
        <details>
          <summary className="cursor-pointer rounded-sm text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {rest.length} more {rest.length === 1 ? 'field' : 'fields'}
          </summary>
          <div className="pt-1">
            <ChangeList changes={rest} />
          </div>
        </details>
      ) : null}
      <details>
        <summary className="cursor-pointer rounded-sm text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Technical details</summary>
        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-2 text-xs">
          {JSON.stringify({ action: event.action, command: event.command, operation: event.operationId, record: event.entityId, before: event.before, after: event.after }, null, 2)}
        </pre>
      </details>
    </div>
  );
}

const ChangeList = ({ changes }: { changes: FieldChange[] }) => (
  <dl className="space-y-0.5">
    {changes.map((change) => (
      <div key={change.label}>
        <dt className="inline text-muted-foreground">{change.label}: </dt>
        <dd className="inline break-words">
          {change.before === undefined ? null : (
            <>
              <del className="text-muted-foreground decoration-muted-foreground/60">{change.before}</del>
              <span className="text-muted-foreground"> → </span>
            </>
          )}
          <ins className="font-medium no-underline">{change.after}</ins>
        </dd>
      </div>
    ))}
  </dl>
);
