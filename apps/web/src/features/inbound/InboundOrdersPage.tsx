import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Meter } from '@/components/meter';
import { Badge, CodeLink, ErrorMessage, Loading, PageHeader, Pager, Toolbar } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useInventorySummary } from '../inventory/data';
import { INBOUND_STATUS_LABELS, inboundStatusTone, isOverdue, useInboundOrders } from './data';

const PAGE = 50;
type State = 'OPEN' | 'CLOSED' | '';

/** Inbound expectations (FR-002): open deliveries first, with received and outstanding quantities. */
export function InboundOrdersPage({ warehouseId }: { warehouseId: string }) {
  const [state, setState] = useState<State>('OPEN');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const orders = useInboundOrders(warehouseId, { state: state || undefined, q: q.trim() || undefined, limit: PAGE, offset });
  const businessDate = useInventorySummary(warehouseId).data?.businessDate;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inbound"
        description="Expected deliveries. Goods are received, inspected at the dock, then put away to storage."
        actions={
          <Button asChild>
            <Link to="/manager/inbound/new">
              <Icon name="plus" />
              New expectation
            </Link>
          </Button>
        }
      />
      <Toolbar label="Filter expectations">
        <Select aria-label="State" className="sm:w-36" value={state} onChange={(event) => { setState(event.target.value as State); setOffset(0); }}>
          <option value="OPEN">Open</option>
          <option value="CLOSED">Closed</option>
          <option value="">All</option>
        </Select>
        <Input aria-label="Search code" placeholder="Search code" className="sm:w-56" value={q} onChange={(event) => { setQ(event.target.value); setOffset(0); }} />
      </Toolbar>
      {orders.isPending ? <Loading /> : null}
      {orders.isError ? <ErrorMessage error={orders.error} onRetry={() => void orders.refetch()} /> : null}
      {orders.data ? (
        <>
          <Table aria-label="Inbound expectations">
            <THead>
              <TR>
                <TH>Code</TH>
                <TH>Expected date</TH>
                <TH>Dock</TH>
                <TH>Status</TH>
                <TH>Progress</TH>
                <TH className="text-right">Expected</TH>
                <TH className="text-right">Received</TH>
                <TH className="text-right">Outstanding</TH>
                <TH className="text-right">Closed short</TH>
                <TH className="text-right">Open exceptions</TH>
              </TR>
            </THead>
            <TBody>
              {orders.data.items.length === 0 ? <EmptyRow colSpan={10}>{q || state !== 'OPEN' ? 'No expectations match.' : 'No open expectations.'}</EmptyRow> : null}
              {orders.data.items.map((order) => (
                <TR key={order.id}>
                  <TD>
                    <CodeLink to={`/manager/inbound/${order.id}`}>{order.code}</CodeLink>
                  </TD>
                  <TD className="whitespace-nowrap">
                    {order.expectedDate}
                    {isOverdue(order, businessDate) ? (
                      <Badge tone="warn" className="ml-2">
                        Overdue
                      </Badge>
                    ) : null}
                  </TD>
                  <TD className="font-mono">{order.receivingLocation.code}</TD>
                  <TD>
                    <Badge dot tone={inboundStatusTone(order.status)}>
                      {INBOUND_STATUS_LABELS[order.status]}
                    </Badge>
                  </TD>
                  <TD className="min-w-28 align-middle">
                    <Meter value={order.received} total={order.expected} tone={order.received >= order.expected ? 'good' : 'info'} label={`${order.received} of ${order.expected} units received`} />
                  </TD>
                  <NumTD>{order.expected}</NumTD>
                  <QtyTD value={order.received} />
                  <QtyTD value={order.remaining} className={order.remaining > 0 ? 'font-medium' : undefined} />
                  <QtyTD value={order.closedShort} />
                  <QtyTD value={order.openExceptions} className={order.openExceptions > 0 ? 'font-semibold text-amber-800' : undefined} />
                </TR>
              ))}
            </TBody>
          </Table>
          <Pager limit={PAGE} offset={offset} total={orders.data.page.total} onChange={setOffset} />
        </>
      ) : null}
    </div>
  );
}
