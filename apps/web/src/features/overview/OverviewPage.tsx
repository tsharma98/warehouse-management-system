import { planningReportSchema, type InboundOrderSummary, type Order, type PlanningReport, type Task, type WarehouseResponse } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Meter, share, utilizationTone } from '@/components/meter';
import { Badge, CodeLink, ErrorMessage, Loading, PageHeader, Panel, Person, textLink } from '@/components/page';
import { Stat, StatGrid } from '@/components/stat';
import { apiRequest } from '@/lib/api';
import { humanize, ORDER_LABELS } from '@/lib/labels';
import { isOverdue, useInboundOrders } from '../inbound/data';
import { stockTotals, useInventorySummary } from '../inventory/data';
import { StockBreakdown } from '../inventory/StockBreakdown';
import { isActive, ORDER_LIST_LIMIT, useOrders } from '../orders/data';
import { Recommendations } from '../planning/Recommendations';
import { byUtilization, highestUtilization } from '../planning/utilization';
import { warehouseKey, warehousePath } from '../setup/data';
import { EXCEPTION_TYPE_LABELS, formatDateTime, TASK_TYPE_LABELS, useExceptions, useTasks } from '../tasks/data';

/** What needs a manager's attention now: live figures that link to the screen where each is handled. */
export function OverviewPage({ warehouseId, warehouse }: { warehouseId: string; warehouse: WarehouseResponse | undefined }) {
  const exceptions = useExceptions(warehouseId, { status: 'OPEN', limit: 5, offset: 0 });
  const active = useTasks(warehouseId, { status: 'ACTIVE', limit: 200, offset: 0 });
  const waiting = useTasks(warehouseId, { status: 'EXCEPTION', limit: 1, offset: 0 });
  const orders = useOrders(warehouseId);
  const inbound = useInboundOrders(warehouseId, { state: 'OPEN', limit: 100, offset: 0 });
  const stock = useInventorySummary(warehouseId);
  // Own cache key: the planning form must load its settings version fresh, not from this view.
  const planning = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'overview-planning'],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/planning/report?historySource=REAL`, { schema: planningReportSchema }),
  });

  const openOrders = orders.data?.items.filter(isActive);
  const onHold = openOrders?.filter((order) => order.holdReason).length;
  const totals = stock.data ? stockTotals(stock.data) : undefined;
  const figure = (query: { isError: boolean }, value: number | undefined) => (query.isError ? <span className="text-base">Unavailable</span> : (value ?? '…'));
  const attention = (value: number | undefined) => (value ? 'warn' : 'neutral');

  return (
    <div className="space-y-5">
      <PageHeader title="Manager workspace" description={warehouse ? `${warehouse.name} · ${warehouse.timezone} · amounts in ${warehouse.currency}` : undefined} />

      <StatGrid>
        <Stat label="Open exceptions" to="/manager/exceptions" icon="alert" tone={attention(exceptions.data?.page.total)} value={figure(exceptions, exceptions.data?.page.total)} />
        <Stat label="Orders on hold" to="/manager/orders?view=hold" icon="orders" tone={attention(onHold)} value={figure(orders, onHold)} note={openOrders ? `of ${openOrders.length} active orders` : undefined} />
        <Stat label="Tasks waiting for a manager" to="/manager/tasks?status=EXCEPTION" icon="tasks" tone={attention(waiting.data?.page.total)} value={figure(waiting, waiting.data?.page.total)} note={active.data ? `of ${active.data.page.total} active` : undefined} />
        <Stat label="Reserved units without stock" to="/manager/orders" icon="box" tone={totals?.deficit ? 'bad' : 'neutral'} value={figure(stock, totals?.deficit)} />
      </StatGrid>

      <Panel
        title="Stock position"
        description={stock.data ? `Units on business date ${stock.data.businessDate}` : undefined}
        actions={
          <Link className={`${textLink} text-sm`} to="/manager/inventory">
            View inventory
          </Link>
        }
      >
        <State query={stock}>
          {totals && stock.data ? (
            <div className="space-y-4">
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
                <Position label="Physical inventory" value={totals.physical} note="Identified goods in the building" />
                <Position label="Available stock" value={totals.available} note="Can be reserved now" />
                <Position label="Reserved stock" value={totals.reserved} note="In storage, promised to orders" />
                <Position label="Unidentified custody" value={stock.data.unidentified.units} note="Held apart; not in physical inventory" warn={stock.data.unidentified.units > 0} />
              </dl>
              <StockBreakdown totals={totals} />
            </div>
          ) : null}
        </State>
      </Panel>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Panel title="Order fulfilment" description={orders.data && orders.data.items.length >= ORDER_LIST_LIMIT ? `Newest ${ORDER_LIST_LIMIT} orders` : 'Orders by stage'}>
          <State query={orders}>{orders.data ? <Fulfilment orders={orders.data.items} /> : null}</State>
        </Panel>
        <Panel title="Inbound" description="Open expectations, earliest first">
          <State query={inbound}>{inbound.data ? <InboundProgress orders={inbound.data.items} total={inbound.data.page.total} today={stock.data?.businessDate} /> : null}</State>
        </Panel>
        <Panel title="Workload" description={active.data && active.data.page.total > active.data.items.length ? `First ${active.data.items.length} of ${active.data.page.total} active tasks` : 'Active tasks by type and person'}>
          <State query={active}>{active.data ? <Workload tasks={active.data.items} /> : null}</State>
        </Panel>
        <Panel title="Storage utilization" description="Fullest locations, including stock on its way there">
          <State query={planning}>{planning.data ? <Utilization locations={planning.data.locations} /> : null}</State>
        </Panel>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
        <Panel title="Recommendations" flush>
          <State query={planning} padded>
            {planning.data ? <Recommendations items={planning.data.recommendations} limit={5} /> : null}
          </State>
        </Panel>
        <Panel title="Latest exceptions" flush>
          <State query={exceptions} padded>
            {exceptions.data?.items.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No open exceptions.</p> : null}
            <ul className="divide-y">
              {exceptions.data?.items.map((item) => {
                const origin = item.inboundOrder?.code ?? item.outboundOrder?.code ?? item.location?.code;
                return (
                  <li key={item.id} className="px-4 py-2.5 text-sm">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-medium">{EXCEPTION_TYPE_LABELS[item.type] ?? humanize(item.type)}</span>
                      <span className="text-xs text-muted-foreground">{formatDateTime(item.createdAt, warehouse?.timezone)}</span>
                    </span>
                    <span className="block text-[0.8125rem] text-muted-foreground">
                      {origin ? <span className="font-mono">{origin}</span> : null}
                      {origin && typeof item.observed?.note === 'string' ? ' · ' : null}
                      {typeof item.observed?.note === 'string' ? item.observed.note : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </State>
        </Panel>
      </div>
    </div>
  );
}

function State({ query, padded = false, children }: { query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; padded?: boolean; children: ReactNode }) {
  const frame = padded ? 'p-4' : undefined;
  if (query.isPending) return <div className={frame}><Loading /></div>;
  return (
    <>
      {query.isError ? <div className={frame}><ErrorMessage error={query.error} onRetry={() => void query.refetch()} /></div> : null}
      {children}
    </>
  );
}

function Position({ label, value, note, warn = false }: { label: string; value: number; note: string; warn?: boolean }) {
  return (
    <div className="border-l-2 border-border pl-3">
      <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
      <dd>
        <span className="text-xl font-semibold tabular-nums">{value}</span>
        {warn ? <Icon name="alert" className="ml-1.5 inline size-4 text-amber-600" /> : null}
        <span className="block text-xs text-muted-foreground">{note}</span>
      </dd>
    </div>
  );
}

/** A labelled horizontal bar on a common scale; the number is always printed. */
function BarRow({ label, value, max, note }: { label: ReactNode; value: number; max: number; note?: ReactNode }) {
  return (
    <li className="grid grid-cols-[6.5rem_minmax(0,1fr)_7.5rem] items-center gap-3 text-[0.8125rem]">
      <span className="truncate">{label}</span>
      <span aria-hidden="true" className="h-2 rounded-r bg-chart-available" style={{ width: `${share(value, max)}%`, minWidth: value > 0 ? 3 : 0 }} />
      <span className="text-right tabular-nums">
        <span className="font-medium">{value}</span>
        {note ? <span className="ml-1.5 text-muted-foreground">{note}</span> : null}
      </span>
    </li>
  );
}

const STAGES = ['OPEN', 'RESERVED', 'RELEASED', 'CANCELLING', 'DISPATCHED'] as const;

function Fulfilment({ orders }: { orders: Order[] }) {
  if (orders.length === 0) return <p className="text-sm text-muted-foreground">No orders yet.</p>;
  const rows = STAGES.map((stage) => {
    const items = orders.filter((order) => order.lifecycle === stage);
    return { stage, count: items.length, held: stage === 'DISPATCHED' ? 0 : items.filter((order) => order.holdReason).length };
  });
  const max = Math.max(...rows.map((row) => row.count));
  return (
    <ul aria-label="Orders by stage" className="space-y-2">
      {rows.map((row) => (
        <BarRow key={row.stage} label={ORDER_LABELS[row.stage]} value={row.count} max={max} note={row.held ? `${row.held} on hold` : undefined} />
      ))}
    </ul>
  );
}

function InboundProgress({ orders, total, today }: { orders: InboundOrderSummary[]; total: number; today: string | undefined }) {
  if (orders.length === 0) return <p className="text-sm text-muted-foreground">No open inbound expectations.</p>;
  const sorted = [...orders].sort((a, b) => a.expectedDate.localeCompare(b.expectedDate) || a.code.localeCompare(b.code));
  return (
    <div className="space-y-2.5">
      <ul className="space-y-2.5">
        {sorted.slice(0, 5).map((order) => {
          const overdue = isOverdue(order, today);
          return (
            <li key={order.id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[0.8125rem]">
              <span className="flex flex-wrap items-center gap-2">
                <CodeLink to={`/manager/inbound/${order.id}`}>{order.code}</CodeLink>
                <span className="text-muted-foreground">due {order.expectedDate}</span>
                {overdue ? <Badge tone="warn">Overdue</Badge> : null}
              </span>
              <span className="tabular-nums">
                {order.received} of {order.expected} received
              </span>
              <Meter className="col-span-2" value={order.received} total={order.expected} label={`${order.code}: ${order.received} of ${order.expected} units received`} />
            </li>
          );
        })}
      </ul>
      {total > 5 ? (
        <Link className={`${textLink} text-sm`} to="/manager/inbound">
          All {total} open expectations
        </Link>
      ) : null}
    </div>
  );
}

function Workload({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) return <p className="text-sm text-muted-foreground">No active tasks.</p>;
  const types = (Object.keys(TASK_TYPE_LABELS) as Task['type'][]).map((type) => {
    const items = tasks.filter((task) => task.type === type);
    return { type, count: items.length, units: items.reduce((sum, task) => sum + task.remaining, 0) };
  });
  const present = types.filter((row) => row.count > 0);
  const max = Math.max(...present.map((row) => row.count));
  const people = new Map<string, { name: string | null; count: number; waiting: number }>();
  for (const task of tasks) {
    const key = task.assignee?.userId ?? '';
    const entry = people.get(key) ?? { name: task.assignee?.displayName ?? null, count: 0, waiting: 0 };
    people.set(key, { ...entry, count: entry.count + 1, waiting: entry.waiting + (task.status === 'EXCEPTION' ? 1 : 0) });
  }
  return (
    <div className="space-y-4">
      <ul aria-label="Active tasks by type" className="space-y-2">
        {present.map((row) => (
          <BarRow key={row.type} label={TASK_TYPE_LABELS[row.type]} value={row.count} max={max} note={`${row.units} ${row.units === 1 ? 'unit' : 'units'} left`} />
        ))}
      </ul>
      <ul aria-label="Active tasks by person" className="divide-y border-t text-[0.8125rem]">
        {[...people.entries()]
          .sort(([, a], [, b]) => b.count - a.count)
          .map(([key, person]) => (
            <li key={key} className="flex items-center justify-between gap-3 py-1.5 last:pb-0">
              <Person name={person.name} />
              <span className="tabular-nums">
                {person.count} {person.count === 1 ? 'task' : 'tasks'}
                {person.waiting ? <span className="text-amber-800"> · {person.waiting} waiting for a manager</span> : null}
              </span>
            </li>
          ))}
      </ul>
    </div>
  );
}

function Utilization({ locations }: { locations: PlanningReport['locations'] }) {
  const known = byUtilization(locations).filter((location) => highestUtilization(location) !== null);
  const unknown = locations.length - known.length;
  return (
    <div className="space-y-2.5">
      {known.length === 0 ? <p className="text-sm text-muted-foreground">No location has a capacity or weight limit with a known load.</p> : null}
      <ul className="space-y-2.5">
        {known.slice(0, 6).map((location) => {
          const used = highestUtilization(location)!;
          const byWeight = location.weightUtilizationPct !== null && Number(location.weightUtilizationPct) === used && used !== Number(location.unitUtilizationPct ?? -1);
          return (
            <li key={location.locationId} className="grid grid-cols-[6rem_1fr_7.5rem] items-center gap-3 text-[0.8125rem]">
              <CodeLink to={`/manager/setup/locations/${location.locationId}`}>{location.code}</CodeLink>
              <Meter value={used} total={100} tone={utilizationTone(used, 100)} label={`${location.code}: ${used}% of its ${byWeight ? 'weight' : 'unit'} limit`} />
              <span className="text-right tabular-nums">
                <span className="font-medium">{used}%</span> <span className="text-muted-foreground">{byWeight ? 'of weight' : 'of units'}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {unknown > 0 ? (
        <p className="text-xs text-muted-foreground">
          {unknown} {unknown === 1 ? 'location has' : 'locations have'} no limit or an unknown load and {unknown === 1 ? 'is' : 'are'} not shown.
        </p>
      ) : null}
    </div>
  );
}
