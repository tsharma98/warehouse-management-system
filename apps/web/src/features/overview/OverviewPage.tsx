import type { InboundOrderSummary, PlanningReport, Task, WarehouseResponse } from '@wms/contracts';
import type { ReactNode } from 'react';
import type { IconName } from '@/components/icons';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Meter, share } from '@/components/meter';
import { Badge, CodeLink, ErrorMessage, Loading, Notice, PageHeader, Person, textLink } from '@/components/page';
import { MARK_TONES, type Tone } from '@/components/tone';
import { cn } from '@/lib/utils';
import { ORDER_LABELS } from '@/lib/labels';
import { useActiveTasks, useOpenExceptions } from '../floor-plan/data';
import { ZoneSummary } from '../floor-plan/ZoneSummary';
import { isOverdue, useInboundOrders } from '../inbound/data';
import { stockTotals, useInventorySummary } from '../inventory/data';
import { StockBreakdown } from '../inventory/StockBreakdown';
import { ORDER_STAGES, useOrderCounts, useWaitingOrders, type OrderCounts } from '../orders/data';
import { useOverviewPlanning } from '../planning/data';
import { WorkHours } from '../planning/WorkHours';
import { TASK_TYPE_LABELS } from '../tasks/data';
import { buildAttention } from './attention';
import { AttentionList } from './AttentionList';

/**
 * Control tower: where goods and problems are, what waits for a manager, and how the day stands.
 * Every figure is a live read and links to its own screen. There is no overall score: it would
 * hide the cause, and no approved rule defines one.
 */
export function OverviewPage({ warehouseId, warehouse }: { warehouseId: string; warehouse: WarehouseResponse | undefined }) {
  const exceptions = useOpenExceptions(warehouseId);
  const active = useActiveTasks(warehouseId);
  const orders = useOrderCounts(warehouseId);
  const waitingOrders = useWaitingOrders(warehouseId);
  const inbound = useInboundOrders(warehouseId, { state: 'OPEN', limit: 100, offset: 0 });
  const stock = useInventorySummary(warehouseId);
  const planning = useOverviewPlanning(warehouseId);

  const totals = stock.data ? stockTotals(stock.data) : undefined;
  const waiting = active.data?.items.filter((task) => task.status === 'EXCEPTION').length;
  const figure = (query: { isError: boolean }, value: number | undefined) => (query.isError ? <span className="text-base">Unavailable</span> : (value ?? '…'));
  const tone = (value: number | undefined): Tone => (value ? 'warn' : 'neutral');

  const attention = buildAttention({
    tasks: active.data?.items,
    exceptions: exceptions.data?.items,
    orders: waitingOrders.data?.items,
    planning: planning.data,
  });
  const reading = [active, exceptions, waitingOrders, planning].some((query) => query.isPending);
  const partial = ([['tasks', active], ['exceptions', exceptions], ['orders', waitingOrders]] as const).flatMap(([name, query]) => (query.data?.complete === false ? [name] : []));
  // Counted only when every source was read in full: a partial count would read as a total.
  const attentionCount = reading || attention.missing.length > 0 || partial.length > 0 ? null : attention.entries.reduce((sum, entry) => sum + ('items' in entry ? entry.items.length : 1), 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Control tower" description={warehouse ? `${warehouse.name} · ${warehouse.timezone}${stock.data ? ` · business date ${stock.data.businessDate}` : ''}` : undefined} />

      <dl aria-label="Key figures" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Kpi label="Open exceptions" to="/manager/exceptions" icon="alert" tone={tone(exceptions.data?.total)} value={figure(exceptions, exceptions.data?.total)} note="Recorded, not yet resolved" />
        <Kpi label="Orders on hold" to="/manager/orders?held=true" icon="orders" tone={tone(orders.data?.held)} value={figure(orders, orders.data?.held)} note={orders.data ? `of ${orders.data.active} active orders` : undefined} />
        <Kpi label="Tasks waiting for a manager" to="/manager/tasks?status=EXCEPTION" icon="tasks" tone={tone(waiting)} value={figure(active, waiting)} note={active.data ? `of ${active.data.total} active` : undefined} />
        <Kpi label="Reserved units without stock" to="/manager/orders" icon="box" tone={totals?.deficit ? 'bad' : 'neutral'} value={figure(stock, totals?.deficit)} note="Promised to orders, no stock behind them" />
      </dl>

      {/* On a narrow screen the list comes first: what to do matters more than where. */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Surface
          title="Needs attention"
          description="Stopped work, places above a limit and expired goods first; then warnings and the forecast"
          className="xl:order-last"
          flush
          actions={attentionCount ? <Badge tone="neutral" data-testid="attention-count">{attentionCount} {attentionCount === 1 ? 'item' : 'items'}</Badge> : undefined}
        >
          <AttentionList entries={attention.entries} missing={attention.missing} loading={reading} partial={partial} timezone={warehouse?.timezone} />
        </Surface>
        <section aria-label="Warehouse by zone" className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-base font-semibold">Warehouse by zone</h2>
            <span className="flex gap-4">
              <Link className={`${textLink} text-[0.8125rem]`} to="/manager/floor-plan?view=3d">
                3D view
              </Link>
              <Link className={`${textLink} text-[0.8125rem]`} to="/manager/floor-plan">
                Open floor plan
              </Link>
            </span>
          </div>
          <ZoneSummary warehouseId={warehouseId} />
        </section>
      </div>

      <Surface
        title="Stock position"
        actions={
          <Link className={`${textLink} text-sm`} to="/manager/inventory">
            View inventory
          </Link>
        }
      >
        <State query={stock}>
          {totals && stock.data ? (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 xl:grid-cols-4">
                <Position label="Physical inventory" value={totals.physical} note="Identified goods in the building" />
                <Position label="Available stock" value={totals.available} note="Can be reserved now" />
                <Position label="Reserved stock" value={totals.reserved} note="In storage, promised to orders" />
                <Position label="Unidentified custody" value={stock.data.unidentified.units} note="Held apart; not in physical inventory" warn={stock.data.unidentified.units > 0} />
              </dl>
              <StockBreakdown totals={totals} />
            </div>
          ) : null}
        </State>
      </Surface>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="grid min-w-0 items-start gap-6 2xl:grid-cols-2">
          <Surface title="Inbound" description="Open deliveries: still arriving first, then by date">
            <State query={inbound}>{inbound.data ? <InboundProgress orders={inbound.data.items} total={inbound.data.page.total} today={stock.data?.businessDate} /> : null}</State>
          </Surface>
          <Surface title="Work now" description={active.data && !active.data.complete ? `First ${active.data.items.length} of ${active.data.total} active tasks` : 'Active tasks by type and person'}>
            <State query={active}>{active.data ? <Workload tasks={active.data.items} /> : null}</State>
          </Surface>
        </div>
        <div className="grid min-w-0 items-start gap-6 2xl:grid-cols-2">
          <Surface title="Orders" description="All orders by stage">
            <State query={orders}>{orders.data ? <Fulfilment stages={orders.data.stages} /> : null}</State>
          </Surface>
          <Surface
            title="Workforce and shortage"
            description={planning.data ? `Calculated for ${planning.data.workforce.planningDays} days from your planning settings` : 'Calculated from your planning settings'}
            actions={
              <Link className={`${textLink} text-sm`} to="/manager/planning">
                Planning
              </Link>
            }
          >
            <State query={planning}>{planning.data ? <Outlook report={planning.data} /> : null}</State>
          </Surface>
        </div>
      </div>
    </div>
  );
}

/**
 * One key figure. `tone` marks a figure that needs attention, with its icon and border, never colour
 * alone; the whole card links to the screen where it is handled.
 */
function Kpi({ label, value, note, to, tone, icon }: { label: string; value: ReactNode; note?: ReactNode; to: string; tone: Tone; icon: IconName }) {
  return (
    <div className={cn('relative rounded-[10px] border bg-card p-4 transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-ring/50', tone === 'warn' && 'border-warning/45', tone === 'bad' && 'border-error/45')}>
      <dt className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <Link to={to} className="outline-none after:absolute after:inset-0 after:rounded-[10px]">
          {label}
        </Link>
        <Icon name={icon} className={cn('size-4', MARK_TONES[tone])} />
      </dt>
      <dd className="mt-1.5">
        <span className="block text-[1.875rem] font-semibold leading-9 tracking-tight tabular-nums">{value}</span>
        {note ? <span className="block text-xs leading-4 text-muted-foreground">{note}</span> : null}
      </dd>
    </div>
  );
}

/** A white section with its heading: radius 10, padding 16, one quiet border. */
function Surface({ title, description, actions, children, className, flush = false }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; /** Rows reach the edges. */ flush?: boolean }) {
  return (
    <section aria-label={title} className={cn('min-w-0 rounded-[10px] border bg-card', className)}>
      <div className="space-y-0.5 px-4 pb-3 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="text-base font-semibold leading-6">{title}</h2>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
        {description ? <p className="text-xs leading-[1.125rem] text-muted-foreground">{description}</p> : null}
      </div>
      <div className={flush ? undefined : 'px-4 pb-4'}>{children}</div>
    </section>
  );
}

/** Rows per panel; the rest is named and linked. */
const ROWS = 5;

/** Hours, people and shortage for the planning period. Without a forecast, one sentence says why. */
function Outlook({ report }: { report: PlanningReport }) {
  const { workforce, history } = report;
  const short = report.forecast.filter((row) => Number(row.shortage ?? 0) > 0).sort((a, b) => Number(b.shortage) - Number(a.shortage));
  const waitingForStock = report.forecast.filter((row) => Number(row.unbackedBacklog) > 0).sort((a, b) => Number(b.unbackedBacklog) - Number(a.unbackedBacklog));
  return (
    <div className="space-y-3 text-[0.8125rem]">
      <WorkHours operations={workforce.operations} />
      {workforce.requiredWorkers !== null ? (
        <p>
          <span className="font-semibold tabular-nums">{workforce.requiredWorkers}</span> {workforce.requiredWorkers === '1' ? 'person' : 'people'} needed, {workforce.availableWorkers ?? 'unknown'} planned.
        </p>
      ) : null}
      {history.confidence === 'UNAVAILABLE' ? (
        <Notice>
          <p>No forecast, so required people and shortage are unavailable: order history covers {history.coveredDays} of {history.requestedDays} days.</p>
        </Notice>
      ) : short.length > 0 ? (
        <ul aria-label="Projected shortage">
          {short.slice(0, ROWS).map((row) => (
            <li key={row.skuId}>
              <span className="font-mono">{row.skuCode}</span>: <span className="font-semibold tabular-nums">{row.shortage}</span> short
            </li>
          ))}
          <More count={short.length - ROWS} what="short" to="/manager/planning" />
        </ul>
      ) : (
        <p>No projected shortage.</p>
      )}
      {waitingForStock.length > 0 ? (
        <ul aria-label="Ordered without reserved stock" className="space-y-1">
          {waitingForStock.slice(0, ROWS).map((row) => (
            <li key={row.skuId}>
              <span className="font-semibold tabular-nums">{row.unbackedBacklog}</span> units of <span className="font-mono">{row.skuCode}</span> ordered without reserved stock, {row.available} available.
            </li>
          ))}
          <More count={waitingForStock.length - ROWS} what="ordered without reserved stock" to="/manager/planning" />
        </ul>
      ) : null}
    </div>
  );
}

/** Says how many products a short list leaves out, and where they are. */
function More({ count, what, to }: { count: number; what: string; to: string }) {
  if (count <= 0) return null;
  return (
    <li>
      <Link className={textLink} to={to}>
        {count} more {count === 1 ? 'product' : 'products'} {what}
      </Link>
    </li>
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
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        <span className="text-2xl font-semibold leading-8 tracking-tight tabular-nums">{value}</span>
        {warn ? <Icon name="alert" className="ml-1.5 inline size-4 text-warning" /> : null}
        <span className="block text-xs text-muted-foreground">{note}</span>
      </dd>
    </div>
  );
}

/** A labelled horizontal bar on a common scale; the number is always printed. */
function BarRow({ label, value, max, note }: { label: ReactNode; value: number; max: number; note?: ReactNode }) {
  return (
    <li className="grid grid-cols-[5.5rem_minmax(0,1fr)_7rem] items-center gap-3 text-[0.8125rem]">
      <span className="truncate">{label}</span>
      <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-chart-track">
        <span className="block h-full rounded-full bg-chart-available" style={{ width: `${share(value, max)}%`, minWidth: value > 0 ? 3 : 0 }} />
      </span>
      <span className="text-right tabular-nums">
        <span className="font-medium">{value}</span>
        {note ? <span className="ml-1.5 text-muted-foreground">{note}</span> : null}
      </span>
    </li>
  );
}

function Fulfilment({ stages }: { stages: OrderCounts['stages'] }) {
  const max = Math.max(...ORDER_STAGES.map((stage) => stages[stage].total));
  if (max === 0) return <p className="text-sm text-muted-foreground">No orders yet.</p>;
  return (
    <ul aria-label="Orders by stage" className="space-y-2">
      {ORDER_STAGES.map((stage) => (
        <BarRow key={stage} label={ORDER_LABELS[stage]} value={stages[stage].total} max={max} note={stages[stage].held ? `${stages[stage].held} on hold` : undefined} />
      ))}
    </ul>
  );
}

function InboundProgress({ orders, total, today }: { orders: InboundOrderSummary[]; total: number; today: string | undefined }) {
  if (orders.length === 0) return <p className="text-sm text-muted-foreground">No open deliveries.</p>;
  const sorted = [...orders].sort((a, b) => Number(a.remaining === 0) - Number(b.remaining === 0) || a.expectedDate.localeCompare(b.expectedDate) || a.code.localeCompare(b.code));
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
          All {total} open deliveries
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
          .slice(0, ROWS)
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
      {people.size > ROWS ? (
        <Link className={`${textLink} text-sm`} to="/manager/tasks">
          {people.size - ROWS} more {people.size - ROWS === 1 ? 'person' : 'people'} with tasks
        </Link>
      ) : null}
    </div>
  );
}
