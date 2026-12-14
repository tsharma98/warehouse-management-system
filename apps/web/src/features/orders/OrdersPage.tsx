import { orderSchema, type Order } from '@wms/contracts';
import { useEffect, useEffectEvent, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { Icon } from '@/components/icons';
import { Meter } from '@/components/meter';
import { Badge, CodeLink, EmptyState, ErrorMessage, Loading, Notice, PageHeader, Pager, textLink, Toolbar } from '@/components/page';
import { Tabs } from '@/components/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { ORDER_LABELS, ORDER_TONES } from '@/lib/labels';
import { useOrderCommand } from '../outbound/useOrderCommand';
import { orderUnits, useOrders } from './data';
import { changeOrderFilters, lastPageOffset, MAX_ORDER_SEARCH, orderFilters, type OrderFilterChange } from './filters';

const LIFECYCLES = Object.entries(ORDER_LABELS) as [Order['lifecycle'], string][];
const STATUS_TABS = [{ id: '', label: 'All' }, ...LIFECYCLES.map(([id, label]) => ({ id, label }))] as const;

/** Customer orders with their allocation progress, filtered and paged by the server. One order opens on its own page. */
export function OrdersPage({ warehouseId, userId }: { warehouseId: string; userId: string }) {
  const [params, setParams] = useSearchParams();
  const filters = orderFilters(params);
  const orders = useOrders(warehouseId, filters);
  const [result, setResult] = useState<Order | null>(null);

  // Advice, tasks and exceptions link to an order as `?order=<id>`, whatever page it is on.
  const linked = params.get('order');
  if (linked) return <Navigate to={`/manager/orders/${linked}`} replace />;

  // The address holds the filters and the page, so coming back from an order returns to the same rows.
  // Read it directly: the router renders a change slightly later, so `params` would drop the first of two quick changes.
  const change = (next: OrderFilterChange) => setParams(changeOrderFilters(new URLSearchParams(window.location.search), next), { replace: true });
  const filtered = Boolean(filters.lifecycle || filters.held !== undefined || filters.q);
  const items = orders.data?.items ?? [];
  const total = orders.data?.page.total ?? 0;
  /** The rows of the previous page or filter stay visible until the new ones arrive. */
  const loadingPage = orders.isPlaceholderData;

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
        <Tabs label="Order status" value={filters.lifecycle ?? ''} onChange={(lifecycle) => change({ lifecycle })} items={STATUS_TABS} />
        <Toolbar label="Filter orders">
          <Select aria-label="Hold" className="sm:w-40" value={filters.held === undefined ? '' : String(filters.held)} onChange={(event) => change({ held: event.target.value })}>
            <option value="">Held or not</option>
            <option value="true">On hold</option>
            <option value="false">Not on hold</option>
          </Select>
          <OrderSearch applied={filters.q ?? ''} onApply={(q) => change({ q })} />
        </Toolbar>
      </div>
      {result ? (
        <Notice role="status" tone={result.holdReason ? 'warn' : 'good'}>
          <p>{result.holdReason ? `${result.code} is on hold: ${result.holdReason}` : `${result.code}: all units reserved.`}</p>
        </Notice>
      ) : null}
      {orders.isPending ? <Loading /> : null}
      {orders.isError ? <ErrorMessage error={orders.error} onRetry={() => void orders.refetch()} /> : null}
      {orders.data && items.length === 0 ? (
        total > 0 ? (
          <EmptyState
            icon="orders"
            title="This page no longer has orders"
            action={
              <Button type="button" size="sm" variant="outline" onClick={() => change({ offset: lastPageOffset(total, filters.limit) })}>
                Go to the last page
              </Button>
            }
          >
            The list is now shorter: {total} {total === 1 ? 'order' : 'orders'}.
          </EmptyState>
        ) : (
          <EmptyState icon="orders" title={filtered ? 'No order matches these filters' : 'No orders yet'}>
            {filtered ? undefined : 'Create an order to reserve stock for it.'}
          </EmptyState>
        )
      ) : null}
      {items.length > 0 ? (
        <Table aria-label="Orders" aria-busy={loadingPage} className={loadingPage ? 'opacity-60' : undefined}>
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
            {items.map((order) => (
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
                <TD className="min-w-48 max-w-80">{order.holdReason ? <span className="text-amber-800">{order.holdReason}</span> : <span className="text-muted-foreground">—</span>}</TD>
                <TD className="text-right">
                  {order.lifecycle === 'OPEN' ? (
                    <OpenOrderActions
                      warehouseId={warehouseId}
                      userId={userId}
                      order={order}
                      onAllocated={setResult}
                    />
                  ) : null}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      ) : null}
      {items.length > 0 ? (
        // One page at a time: the buttons act on the page on screen, so they wait until it is current.
        <Pager limit={filters.limit} offset={orders.data!.page.offset} total={total} onChange={(offset) => { if (!loadingPage) change({ offset }); }} />
      ) : null}
    </div>
  );
}

/** Search box that applies shortly after the last keystroke, and follows the address when it changes elsewhere. */
function OrderSearch({ applied, onApply }: { applied: string; onApply: (q: string) => void }) {
  const [text, setText] = useState(applied);
  const [seen, setSeen] = useState(applied);
  const [sent, setSent] = useState(applied);
  if (applied !== seen) {
    setSeen(applied);
    if (applied !== sent) {
      setText(applied);
      setSent(applied);
    }
  }
  const apply = useEffectEvent((q: string) => {
    setSent(q);
    onApply(q);
  });
  const wanted = text.trim();
  useEffect(() => {
    if (wanted === sent) return;
    const timer = setTimeout(() => apply(wanted), 250);
    return () => clearTimeout(timer);
  }, [wanted, sent]);
  return <Input type="search" aria-label="Search orders" placeholder="Search order code" className="sm:w-56" maxLength={MAX_ORDER_SEARCH} value={text} onChange={(event) => setText(event.target.value)} />;
}

/** Edit and Allocate in the list, sharing the order's one unresolved command with its own page. */
function OpenOrderActions({ warehouseId, userId, order, onAllocated }: { warehouseId: string; userId: string; order: Order; onAllocated: (order: Order | null) => void }) {
  const command = useOrderCommand(warehouseId, userId, order);
  const allocate = async () => {
    onAllocated(null);
    const result = await command.send('/reserve', { expectedVersion: order.version }, 'Allocate order');
    if (result !== null) onAllocated(orderSchema.parse(result));
  };
  return (
    <div className="space-y-1.5">
      <div className="flex justify-end gap-1.5">
        {command.locked ? null : (
          <Button asChild size="sm" variant="ghost">
            <Link to={`/manager/orders/${order.id}/edit`}>Edit</Link>
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={command.locked} onClick={() => void allocate()}>
          Allocate
        </Button>
      </div>
      {command.pending && !command.busy ? (
        <p role="alert" className="text-xs text-amber-800">
          Not confirmed yet: {command.pending.label}.{' '}
          <Link className={textLink} to={`/manager/orders/${order.id}`}>
            Settle it on the order
          </Link>
        </p>
      ) : null}
      {command.error && !command.pending ? <ErrorMessage error={command.error} /> : null}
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
