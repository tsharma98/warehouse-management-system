import { auditListSchema, movementListSchema, type Order } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { SegmentedBar } from '@/components/meter';
import { ErrorMessage, Loading, Notice, Panel, textLink } from '@/components/page';
import { apiRequest } from '@/lib/api';
import { readAll } from '@/lib/read-all';
import { cn } from '@/lib/utils';
import { actionLabel } from '../audit/changes';
import { units } from '../floor-plan/load';
import { queryString, warehouseKey, warehousePath } from '../setup/data';
import { formatDateTime } from '../tasks/data';
import { accountForPicked, orderCover } from './accounting';
import { FULFILMENT_STEPS, type FulfilmentStep, type OutboundDetail } from './data';

/** Steps of an order that moves forward, with the units behind them. */
export function OrderProgress({ order, step }: { order: Order; step: FulfilmentStep }) {
  const reached = FULFILMENT_STEPS.indexOf(step);
  const cover = orderCover(order);
  return (
    <section aria-label="Progress" className="@container space-y-4 rounded-lg border bg-card px-4 py-3.5 shadow-xs">
      <ol aria-label="Order progress" className="flex overflow-x-auto pb-0.5">
        {FULFILMENT_STEPS.map((name, index) => {
          const done = index <= reached;
          return (
            <li key={name} aria-current={index === reached ? 'step' : undefined} className="flex min-w-max flex-1 items-center gap-2 last:flex-none @max-[50rem]:gap-1.5">
              <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full border text-[0.6875rem] font-semibold', done ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-muted-foreground')}>
                {done ? <Icon name="check" className="size-3" strokeWidth={3} /> : index + 1}
              </span>
              {/* In a narrow card only the current step is written out; the others keep their name for screen readers. */}
              <span className={cn('whitespace-nowrap text-[0.8125rem]', index === reached ? 'font-semibold' : done ? '@max-[50rem]:sr-only' : 'text-muted-foreground @max-[50rem]:sr-only')}>
                {name}
                {done ? <span className="sr-only"> (done)</span> : null}
              </span>
              {index < FULFILMENT_STEPS.length - 1 ? <span aria-hidden="true" className={cn('mx-2 h-px min-w-3 flex-1 @max-[50rem]:mr-1.5 @max-[50rem]:ml-0 @max-[50rem]:min-w-1.5', index < reached ? 'bg-primary' : 'bg-border')} /> : null}
            </li>
          );
        })}
      </ol>
      {cover && order.lifecycle !== 'DISPATCHED' ? (
        <div className="space-y-2.5 border-t pt-3">
          <p className="text-sm">
            <span className="font-semibold tabular-nums">{headline(order, cover.picked, cover.reserved, cover.ordered)}</span>
            {order.lifecycle === 'RELEASED' ? <span className="text-muted-foreground"> Packing, staging and dispatch count for the complete package, not per unit.</span> : null}
          </p>
          <SegmentedBar
            label="Ordered units"
            segments={[
              { label: 'Picked', value: cover.picked, color: 'bg-chart-custody' },
              { label: 'Reserved in storage', value: cover.reserved, color: 'bg-chart-reserved' },
              { label: 'Without stock', value: cover.uncovered, color: 'bg-chart-backlog' },
            ]}
          />
        </div>
      ) : null}
    </section>
  );
}

const headline = (order: Order, picked: number, reserved: number, ordered: number): string => (order.lifecycle === 'RELEASED' ? `${picked} of ${units(ordered)} picked.` : `${reserved} of ${units(ordered)} reserved.`);

/** Picks, returns and losses of the products of one order, over all orders. */
function useOrderMovements(warehouseId: string, order: Order, enabled: boolean) {
  const skuIds = [...new Set(order.lines.map((line) => line.skuId))];
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'order-movements', order.id],
    queryFn: async () => {
      const lists = await Promise.all(skuIds.flatMap((skuId) => (['PICK', 'RECOVERY', 'ADJUSTMENT_LOSS'] as const).map((type) => readAll(`${warehousePath(warehouseId)}/inventory/movements${queryString({ skuId, type })}`, movementListSchema))));
      return { items: lists.flatMap((list) => list.items), complete: lists.every((list) => list.complete) };
    },
    enabled,
  });
}

/**
 * A cancelled order does not move forward, so it has no step line. The question is where the
 * picked goods are, and what is still missing before the order can close.
 */
export function CancellationSummary({ warehouseId, order, outbound }: { warehouseId: string; order: Order; outbound: OutboundDetail | undefined }) {
  const cancelled = order.lifecycle === 'CANCELLED';
  const anyPick = outbound?.tasks.some((task) => task.type === 'PICK') ?? false;
  const movements = useOrderMovements(warehouseId, order, anyPick);
  const goods = outbound && movements.data?.complete ? accountForPicked(order, outbound, movements.data.items) : null;
  const custody = outbound?.custody ?? [];
  const withOrder = custody.reduce((sum, row) => sum + row.quantity, 0);
  const open = outbound?.tasks.filter((task) => ['OPEN', 'IN_PROGRESS', 'EXCEPTION'].includes(task.status)).length ?? 0;
  const history = (
    <Link className={textLink} to={`/manager/audit?entityType=order&entityId=${order.id}`}>
      change history
    </Link>
  );
  return (
    <div className="space-y-5">
      <Notice tone={cancelled ? 'neutral' : 'warn'} title={cancelled ? 'Order cancelled' : 'Cancellation in progress'}>
        <p>
          {cancelled
            ? 'Nothing was dispatched, and the order holds no stock any more. Returns and losses of picked goods are recorded as movements under Inventory.'
            : 'The order is cancelled only after stopped work is acknowledged and verified, and every picked unit has been returned by scan or recorded as lost. Use the recovery steps below.'}
        </p>
      </Notice>
      {outbound ? (
        <Panel title={goods && goods.picked > 0 ? `${units(goods.picked)} ${goods.picked === 1 ? 'was' : 'were'} picked. Where are they now?` : 'Picked goods'} label="Picked goods of the cancelled order">
          <div className="space-y-4">
            {anyPick && movements.isPending ? <Loading /> : null}
            {goods && goods.picked > 0 ? (
              <SegmentedBar
                label="Picked units"
                segments={[
                  { label: 'Returned', value: goods.returned, color: 'bg-chart-available' },
                  { label: 'Recorded as lost', value: goods.lost, color: 'bg-chart-restricted' },
                  { label: 'Still with this order', value: goods.withOrder, color: 'bg-chart-custody' },
                ]}
              />
            ) : null}
            {!anyPick || goods?.picked === 0 ? <p className="text-sm">Nothing was picked, so nothing has to come back.</p> : null}
            {anyPick && !movements.isPending && !goods ? (
              <p className="text-sm">
                <span className="font-semibold tabular-nums">{units(withOrder)}</span> still with this order. Returned and lost units cannot be told apart here; see the {history}.
              </p>
            ) : null}
            {cancelled ? null : (
              <div className="space-y-2 border-t pt-3">
                <h3 className="text-sm font-semibold">Before this order can close</h3>
                <ul className="space-y-2 text-sm">
                  <Condition done={open === 0}>{open === 0 ? 'Work has stopped: no task is open.' : `${open} ${open === 1 ? 'task is' : 'tasks are'} still open. Stopped work must be acknowledged and verified.`}</Condition>
                  <Condition done={withOrder === 0}>
                    {withOrder === 0 ? 'No picked goods are left with this order.' : `${units(withOrder)} must be returned by scan or recorded as lost: ${custody.map((row) => `${row.quantity} ${row.skuCode}${row.batchCode ? ` (${row.batchCode})` : ''} at ${row.locationCode}`).join(', ')}.`}
                  </Condition>
                  {outbound.exceptions.length > 0 ? <Condition done={false}>{outbound.exceptions.length === 1 ? 'An open exception waits' : `${outbound.exceptions.length} open exceptions wait`} for a decision.</Condition> : null}
                </ul>
              </div>
            )}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

function Condition({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <Icon name={done ? 'checkCircle' : 'alert'} className={cn('mt-0.5 size-4 shrink-0', done ? 'text-emerald-600' : 'text-amber-600')} />
      <span>
        <span className="sr-only">{done ? 'Done: ' : 'Missing: '}</span>
        {children}
      </span>
    </li>
  );
}

const EVENTS = 8;
/** Repeated checks without a change; the audit trail has them. */
const ROUTINE = new Set(['outbound.revalidate', 'order.revalidate']);

/** The latest recorded events of one order, in plain words. The full record is in the audit trail. */
export function OrderHistory({ warehouseId, orderId, timezone }: { warehouseId: string; orderId: string; timezone?: string }) {
  const audit = useQuery({
    queryKey: [...warehouseKey(warehouseId), 'audit', 'order', orderId],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/audit${queryString({ entityType: 'order', entityId: orderId, limit: 50, offset: 0 })}`, { schema: auditListSchema }),
  });
  return (
    <Panel title="What happened" description={timezone ? `Newest first, times in ${timezone}` : 'Newest first'}>
      {audit.isPending ? <Loading /> : null}
      {audit.isError ? <ErrorMessage error={audit.error} onRetry={() => void audit.refetch()} /> : null}
      {audit.data ? (
        <ol aria-label="Order history" className="space-y-3 border-l pl-3.5">
          {audit.data.items
            .filter((event) => event.reason !== null || !ROUTINE.has(event.action))
            .slice(0, EVENTS)
            .map((event) => (
            <li key={event.id} className="relative text-[0.8125rem] leading-5">
              <span aria-hidden="true" className="absolute -left-[1.125rem] top-1.5 size-2 rounded-full border-2 border-card bg-muted-foreground" />
              <span className="font-medium">{actionLabel(event.action)}</span>
              {event.reason ? <span className="block">“{event.reason}”</span> : null}
              <span className="block text-xs text-muted-foreground">
                {event.actor.displayName} · {formatDateTime(event.createdAt, timezone)}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      <p className="pt-3 text-sm">
        <Link className={textLink} to={`/manager/audit?entityType=order&entityId=${orderId}`}>
          Change history of this order
        </Link>
      </p>
    </Panel>
  );
}
