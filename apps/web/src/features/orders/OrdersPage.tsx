import { orderSchema, type Order } from '@wms/contracts';
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { Icon } from '@/components/icons';
import { Meter } from '@/components/meter';
import { Badge, CodeLink, EmptyState, ErrorMessage, Loading, Notice, PageHeader, Toolbar } from '@/components/page';
import { Tabs } from '@/components/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useCommand } from '@/lib/command';
import { ORDER_LABELS, ORDER_TONES } from '@/lib/labels';
import { warehouseKey, warehousePath } from '../setup/data';
import { isActive, orderUnits, useOrders } from './data';

const ORDER_LIST_LIMIT = 200;
type View = 'active' | 'hold' | 'dispatched' | 'cancelled' | 'all';

const VIEWS: { id: View; label: string; matches: (order: Order) => boolean }[] = [
  { id: 'active', label: 'Active', matches: isActive },
  { id: 'hold', label: 'On hold', matches: (order) => isActive(order) && order.holdReason !== null },
  { id: 'dispatched', label: 'Dispatched', matches: (order) => order.lifecycle === 'DISPATCHED' },
  { id: 'cancelled', label: 'Cancelled', matches: (order) => order.lifecycle === 'CANCELLED' },
  { id: 'all', label: 'All', matches: () => true },
];
const isView = (value: string | null): value is View => VIEWS.some((view) => view.id === value);

/** Customer orders with their allocation progress. One order opens on its own page. */
export function OrdersPage({ warehouseId }: { warehouseId: string }) {
  const [params, setParams] = useSearchParams();
  const orders = useOrders(warehouseId, { limit: ORDER_LIST_LIMIT, offset: 0 });
  const allocate = useCommand(orderSchema, warehouseKey(warehouseId));
  const [q, setQ] = useState('');
  const [result, setResult] = useState<Order | null>(null);

  // Advice, tasks and exceptions link to an order as `?order=<id>`.
  const linked = params.get('order');
  if (linked) return <Navigate to={`/manager/orders/${linked}`} replace />;

  const requested = params.get('view');
  const view = isView(requested) ? requested : 'active';
  const all = orders.data?.items ?? [];
  const search = q.trim().toUpperCase();
  const shown = all.filter((order) => VIEWS.find((item) => item.id === view)!.matches(order) && (!search || order.code.includes(search) || order.lines.some((line) => line.skuCode.includes(search))));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders"
        description="Stock is reserved for a complete order or not at all. An order that cannot be fully backed is held, with the reason."
        actions={
          <Button asChild>
            <Link to="/manager/orders/new">
              <Icon name="plus" />
              New order
            </Link>
          </Button>
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs
          label="Order views"
          value={view}
          onChange={(next) => setParams(next === 'active' ? {} : { view: next }, { replace: true })}
          items={VIEWS.map((item) => ({ id: item.id, label: item.label, count: orders.data ? all.filter(item.matches).length : undefined }))}
        />
        <Toolbar label="Filter orders">
          <Input aria-label="Search orders" placeholder="Search order or SKU code" className="sm:w-60" value={q} onChange={(e) => setQ(e.target.value)} />
        </Toolbar>
      </div>
      {allocate.error ? <ErrorMessage error={allocate.error} /> : null}
      {result ? (
        <Notice role="status" tone={result.holdReason ? 'warn' : 'good'}>
          <p>{result.holdReason ? `${result.code} is on hold: ${result.holdReason}` : `${result.code}: all units reserved.`}</p>
        </Notice>
      ) : null}
      {orders.isPending ? <Loading /> : null}
      {orders.isError ? <ErrorMessage error={orders.error} onRetry={() => void orders.refetch()} /> : null}
      {orders.data && shown.length === 0 ? (
        <EmptyState icon="orders" title={search ? 'No order matches the search' : view === 'hold' ? 'No order is on hold' : 'No orders here'}>
          {view === 'active' && !search ? 'Create an order to reserve stock for it.' : undefined}
        </EmptyState>
      ) : null}
      {shown.length > 0 ? (
        <Table aria-label="Orders">
          <THead>
            <TR>
              <TH>Order</TH>
              <TH>Status</TH>
              <TH>Items</TH>
              <TH className="text-right">Units</TH>
              <TH>Allocated</TH>
              <TH>Hold</TH>
              <TH>
                <span className="sr-only">Actions</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {shown.map((order) => (
              <TR key={order.id}>
                <TD className="whitespace-nowrap">
                  <CodeLink to={`/manager/orders/${order.id}`}>{order.code}</CodeLink>
                  <span className="block text-xs text-muted-foreground">Demand {order.demandDate}</span>
                </TD>
                <TD>
                  <Badge dot tone={ORDER_TONES[order.lifecycle]}>
                    {ORDER_LABELS[order.lifecycle]}
                  </Badge>
                </TD>
                <TD className="max-w-56">
                  <span className="block truncate font-mono">{[...new Set(order.lines.map((line) => line.skuCode))].join(', ')}</span>
                </TD>
                <NumTD>{orderUnits(order).ordered}</NumTD>
                <TD className="min-w-40">
                  <Allocation order={order} />
                </TD>
                <TD className="min-w-48 max-w-80">{order.holdReason && isActive(order) ? <span className="text-amber-800">{order.holdReason}</span> : <span className="text-muted-foreground">—</span>}</TD>
                <TD className="text-right">
                  {order.lifecycle === 'OPEN' ? (
                    <div className="flex justify-end gap-1.5">
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/manager/orders/${order.id}/edit`}>Edit</Link>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={allocate.isPending}
                        onClick={() => {
                          setResult(null);
                          allocate.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/orders/${order.id}/reserve`, body: { expectedVersion: order.version } }, { onSuccess: setResult });
                        }}
                      >
                        Allocate
                      </Button>
                    </div>
                  ) : null}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      ) : null}
      {all.length >= ORDER_LIST_LIMIT ? <p className="text-xs text-muted-foreground">Showing the {ORDER_LIST_LIMIT} most recent orders.</p> : null}
    </div>
  );
}

/** Units backed by reserved stock, picked or dispatched, against units ordered. */
function Allocation({ order }: { order: Order }) {
  if (order.lifecycle === 'CANCELLED') return <span className="text-muted-foreground">—</span>;
  const { ordered, reserved, picked, dispatched, deficit } = orderUnits(order);
  const backed = reserved + picked + dispatched;
  const parts = [reserved ? `${reserved} reserved` : '', picked ? `${picked} picked` : '', dispatched ? `${dispatched} dispatched` : '', deficit ? `${deficit} without stock` : ''].filter(Boolean);
  return (
    <div className="space-y-1">
      <Meter value={backed} total={ordered} tone={deficit > 0 ? 'warn' : backed === ordered ? 'good' : 'info'} label={`${backed} of ${ordered} units allocated`} />
      <span className="block text-xs text-muted-foreground">{parts.join(' · ') || 'Not allocated'}</span>
    </div>
  );
}
