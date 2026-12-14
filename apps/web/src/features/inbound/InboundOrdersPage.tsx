import { useState } from 'react';
import { Link } from 'react-router';
import { Badge, ErrorMessage, Loading, PageHeader, Pager } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { INBOUND_STATUS_LABELS, inboundStatusTone, useInboundOrders } from './data';

const PAGE = 50;

/** Inbound expectations (FR-002): open deliveries first, with received and outstanding quantities. */
export function InboundOrdersPage({ warehouseId }: { warehouseId: string }) {
  const [state, setState] = useState<'OPEN' | 'CLOSED' | ''>('OPEN');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const orders = useInboundOrders(warehouseId, { state: state || undefined, q: q.trim() || undefined, limit: PAGE, offset });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inbound"
        description="Expected deliveries. Each line gets a receiving task; received goods wait for QC at the dock, then are put away to storage."
        actions={
          <Button asChild>
            <Link to="/manager/inbound/new">New expectation</Link>
          </Button>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Select aria-label="State" className="w-40" value={state} onChange={(e) => { setState(e.target.value as 'OPEN' | 'CLOSED' | ''); setOffset(0); }}>
          <option value="OPEN">Open</option>
          <option value="CLOSED">Closed</option>
          <option value="">All</option>
        </Select>
        <Input aria-label="Search code" placeholder="Search code" className="w-56" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} />
      </div>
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
                <TH className="text-right">Expected</TH>
                <TH className="text-right">Received</TH>
                <TH className="text-right">Outstanding</TH>
                <TH className="text-right">Closed short</TH>
                <TH className="text-right">Open exceptions</TH>
              </TR>
            </THead>
            <TBody>
              {orders.data.items.length === 0 ? <EmptyRow colSpan={9}>No expectations.</EmptyRow> : null}
              {orders.data.items.map((order) => (
                <TR key={order.id}>
                  <TD>
                    <Link className="font-mono font-medium underline-offset-4 hover:underline" to={`/manager/inbound/${order.id}`}>
                      {order.code}
                    </Link>
                  </TD>
                  <TD>{order.expectedDate}</TD>
                  <TD className="font-mono">{order.receivingLocation.code}</TD>
                  <TD>
                    <Badge tone={inboundStatusTone(order.status)}>{INBOUND_STATUS_LABELS[order.status]}</Badge>
                  </TD>
                  <NumTD>{order.expected}</NumTD>
                  <NumTD>{order.received}</NumTD>
                  <NumTD>{order.remaining}</NumTD>
                  <NumTD>{order.closedShort}</NumTD>
                  <NumTD className={order.openExceptions > 0 ? 'font-semibold text-amber-700' : undefined}>{order.openExceptions}</NumTD>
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
