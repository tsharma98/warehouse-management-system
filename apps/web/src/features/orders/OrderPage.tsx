import { orderSchema, type Order } from '@wms/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Icon } from '@/components/icons';
import { Badge, CodeLink, Disclosure, ErrorMessage, Facts, Loading, Notice, PageHeader, Panel } from '@/components/page';
import { Button } from '@/components/ui/button';
import { NumTD, QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useCommand } from '@/lib/command';
import { ORDER_LABELS, ORDER_TONES, PACKAGE_LABELS } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { FulfilmentPanel } from '../outbound/FulfilmentPanel';
import { CancelOrder, RecoveryTools } from '../outbound/RecoveryTools';
import { useOrderCommand } from '../outbound/useOrderCommand';
import { useLocations, warehouseKey, warehousePath } from '../setup/data';
import { EXCEPTION_TYPE_LABELS } from '../tasks/data';
import { FULFILMENT_STEPS, reachedStep, useOrder, useOutbound, type FulfilmentStep } from './data';

/** One order from demand to dispatch: where it stands, what to do next, and recovery when it goes wrong. */
export function OrderPage({ warehouseId, userId, timezone }: { warehouseId: string; userId: string; timezone?: string }) {
  const { orderId } = useParams();
  const order = useOrder(warehouseId, orderId);
  if (order.isPending) return <Loading />;
  if (order.isError && !order.data) return <ErrorMessage error={order.error} onRetry={() => void order.refetch()} />;
  return <OrderView key={order.data.id} warehouseId={warehouseId} userId={userId} timezone={timezone} order={order.data} />;
}

function OrderView({ warehouseId, userId, timezone, order }: { warehouseId: string; userId: string; timezone?: string; order: Order }) {
  const outbound = useOutbound(warehouseId, order.id);
  const locations = useLocations(warehouseId, { active: true, limit: 200, offset: 0 });
  const change = useCommand(orderSchema, warehouseKey(warehouseId));
  const command = useOrderCommand(warehouseId, userId, order);
  const [done, setDone] = useState<{ label: string; order: Order } | null>(null);
  const pack = outbound.data?.package;
  const codeOf = (locationId: string | null | undefined) => locations.data?.items.find((location) => location.id === locationId)?.code;
  const cancellable = !['CANCELLED', 'CANCELLING', 'DISPATCHED'].includes(order.lifecycle);

  const act = (action: 'reserve' | 'reallocate' | 'revalidate', label: string) => {
    setDone(null);
    change.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/orders/${order.id}/${action}`, body: { expectedVersion: order.version } }, { onSuccess: (result) => setDone({ label, order: result }) });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={order.code}
        back={{ to: '/manager/orders', label: 'Orders' }}
        status={
          <Badge dot tone={ORDER_TONES[order.lifecycle]} data-testid="order-status">
            {ORDER_LABELS[order.lifecycle]}
          </Badge>
        }
        description={`Demand date ${order.demandDate} · ${order.lines.length} ${order.lines.length === 1 ? 'line' : 'lines'}`}
        actions={
          <>
            <RefreshButton warehouseId={warehouseId} />
            {['OPEN', 'RESERVED', 'RELEASED'].includes(order.lifecycle) ? (
              <Button variant="outline" disabled={change.isPending} title="Check again that the reserved stock is still eligible (not expired, frozen or blocked)" onClick={() => act('revalidate', 'Backing checked again')}>
                Revalidate
              </Button>
            ) : null}
            {order.lifecycle === 'RESERVED' ? (
              <Button variant="outline" disabled={change.isPending} title="Replace the reservation with stock that is eligible now" onClick={() => act('reallocate', 'Reservation replaced')}>
                Reallocate
              </Button>
            ) : null}
            {order.lifecycle === 'OPEN' ? (
              <>
                <Button asChild variant="outline">
                  <Link to={`/manager/orders/${order.id}/edit`}>
                    <Icon name="edit" />
                    Edit
                  </Link>
                </Button>
                <Button disabled={change.isPending} onClick={() => act('reserve', 'All units reserved')}>
                  Allocate
                </Button>
              </>
            ) : null}
          </>
        }
      />

      {change.error ? <ErrorMessage error={change.error} /> : null}
      {/* A hold is reported by the hold notice below; only a change without one is a success. */}
      {done && !done.order.holdReason ? (
        <Notice role="status" tone="good">
          <p>{done.label}.</p>
        </Notice>
      ) : null}
      {order.holdReason && order.lifecycle !== 'CANCELLED' ? (
        <Notice tone="warn" role="status" title="On hold">
          <p data-testid="order-hold">{order.holdReason}</p>
          {outbound.data?.exceptions.map((exception) => (
            <p key={exception.id}>
              <span className="font-medium">{EXCEPTION_TYPE_LABELS[exception.type] ?? exception.type}:</span> {exceptionText(exception.observed)}
            </p>
          ))}
        </Notice>
      ) : outbound.data?.exceptions.length ? (
        <Notice tone="warn" role="status" title="Open exceptions on this order">
          {outbound.data.exceptions.map((exception) => (
            <p key={exception.id}>
              <span className="font-medium">{EXCEPTION_TYPE_LABELS[exception.type] ?? exception.type}:</span> {exceptionText(exception.observed)}
            </p>
          ))}
        </Notice>
      ) : null}

      <Progress step={reachedStep(order, pack?.status)} cancelled={order.lifecycle === 'CANCELLED'} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <FulfilmentPanel warehouseId={warehouseId} userId={userId} order={order} outbound={outbound} locations={locations.data?.items ?? []} command={command} />
          <Panel title="Lines" flush>
            <Table flush aria-label="Order lines">
              <THead>
                <TR>
                  <TH>SKU</TH>
                  <TH className="text-right">Ordered</TH>
                  <TH className="text-right">Reserved in storage</TH>
                  <TH className="text-right">Picked</TH>
                  <TH className="text-right">Dispatched</TH>
                  <TH className="text-right" title="Reserved units whose stock was lost">
                    Deficit
                  </TH>
                  <TH className="text-right" title="Reserved units whose stock is no longer eligible">
                    Invalid backing
                  </TH>
                </TR>
              </THead>
              <TBody>
                {order.lines.map((line) => (
                  <TR key={line.id}>
                    <TD className="font-mono font-medium">{line.skuCode}</TD>
                    <NumTD className="font-medium">{line.quantity}</NumTD>
                    <QtyTD value={line.storage} />
                    <QtyTD value={line.custody} />
                    <QtyTD value={line.dispatched} />
                    <QtyTD value={line.deficit} className={line.deficit > 0 ? 'font-semibold text-red-700' : undefined} />
                    <QtyTD value={line.invalidBacking} className={line.invalidBacking > 0 ? 'font-semibold text-amber-800' : undefined} />
                  </TR>
                ))}
              </TBody>
            </Table>
          </Panel>
          {['CANCELLING', 'RELEASED'].includes(order.lifecycle) && outbound.data ? <RecoveryTools warehouseId={warehouseId} order={order} outbound={outbound.data} locations={locations.data?.items ?? []} command={command} /> : null}
          <Lineage order={order} />
        </div>
        <div className="min-w-0 space-y-5">
          <Panel title="Package">
            {pack ? (
              <Facts
                items={[
                  ['Status', PACKAGE_LABELS[pack.status] ?? pack.status],
                  ['Code', <span key="code" className="break-all font-mono text-xs">{pack.code}</span>],
                  ['Packed', pack.packSeq === 0 ? 'Not yet' : pack.packSeq === 1 ? 'Once' : `${pack.packSeq} times`],
                  ['Packing at', codeOf(outbound.data?.packingLocationId) ?? '—'],
                  ['Staging at', codeOf(pack.stagingLocationId) ?? '—'],
                  pack.shipmentRef ? ['Shipment', <span key="ref" className="break-all font-mono text-xs">{pack.shipmentRef}</span>] : null,
                ]}
              />
            ) : (
              <p className="text-sm text-muted-foreground">The package is created when the order is released.</p>
            )}
          </Panel>
          {cancellable ? <CancelOrder order={order} command={command} /> : null}
          <p className="px-1 text-sm">
            <Link className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" to={`/manager/audit?entityType=order&entityId=${order.id}`}>
              Change history of this order
            </Link>
            {timezone ? <span className="block text-xs text-muted-foreground">Times shown in {timezone}</span> : null}
          </p>
        </div>
      </div>
    </div>
  );
}

const exceptionText = (observed: Record<string, unknown> | null): string =>
  typeof observed?.note === 'string' ? observed.note : typeof observed?.reason === 'string' ? observed.reason : 'Awaiting verified resolution.';

function Progress({ step, cancelled }: { step: FulfilmentStep | null; cancelled: boolean }) {
  if (step === null) {
    return (
      <Notice tone={cancelled ? 'neutral' : 'warn'} title={cancelled ? 'Order cancelled' : 'Cancellation in progress'}>
        <p>
          {cancelled
            ? 'Nothing was dispatched. Any picked goods were verified back into recorded custody.'
            : 'The order is cancelled only after stopped work is acknowledged and verified, and every picked unit has been returned by scan. Use the recovery steps below.'}
        </p>
      </Notice>
    );
  }
  const reached = FULFILMENT_STEPS.indexOf(step);
  return (
    <ol aria-label="Order progress" className="flex overflow-x-auto rounded-lg border bg-card px-4 py-3.5 shadow-xs">
      {FULFILMENT_STEPS.map((name, index) => {
        const done = index <= reached;
        return (
          <li key={name} aria-current={index === reached ? 'step' : undefined} className="flex min-w-20 flex-1 items-center gap-2 last:flex-none">
            <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full border text-[0.6875rem] font-semibold', done ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-muted-foreground')}>
              {done ? <Icon name="check" className="size-3" strokeWidth={3} /> : index + 1}
            </span>
            <span className={cn('whitespace-nowrap text-[0.8125rem]', index === reached ? 'font-semibold' : done ? '' : 'text-muted-foreground')}>
              {name}
              {done ? <span className="sr-only"> (done)</span> : null}
            </span>
            {index < FULFILMENT_STEPS.length - 1 ? <span aria-hidden="true" className={cn('mx-2 h-px min-w-3 flex-1', index < reached ? 'bg-primary' : 'bg-border')} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Technical evidence: which balance backs each line, in which bucket, and what replaced what. */
function Lineage({ order }: { order: Order }) {
  const skuOf = (lineId: string) => order.lines.find((line) => line.id === lineId)?.skuCode ?? '—';
  return (
    <Disclosure title="Commitment lineage" description="Technical record of the stock behind each line and every replacement.">
      {order.commitments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No stock has been committed to this order.</p>
      ) : (
        <div className="space-y-3">
          <Table aria-label="Commitment lineage">
            <THead>
              <TR>
                <TH>Commitment</TH>
                <TH>SKU</TH>
                <TH className="text-right">In storage (S)</TH>
                <TH className="text-right">In custody (F)</TH>
                <TH className="text-right">Deficit (D)</TH>
                <TH className="text-right">Dispatched (H)</TH>
                <TH className="text-right">Released (R)</TH>
              </TR>
            </THead>
            <TBody>
              {order.commitments.map((item) => (
                <TR key={item.id}>
                  <TD className="font-mono text-xs">
                    {item.id}
                    <span className="block text-muted-foreground">source {item.sourceBalanceId}</span>
                    <span className="block text-muted-foreground">replaces {item.replacesCommitmentId ?? 'none'}</span>
                  </TD>
                  <TD className="font-mono">{skuOf(item.orderLineId)}</TD>
                  <QtyTD value={item.s} />
                  <QtyTD value={item.f} />
                  <QtyTD value={item.d} />
                  <QtyTD value={item.h} />
                  <QtyTD value={item.r} />
                </TR>
              ))}
            </TBody>
          </Table>
          <p className="text-xs text-muted-foreground">
            See the stock itself under{' '}
            <CodeLink to="/manager/inventory">Inventory</CodeLink>.
          </p>
        </div>
      )}
    </Disclosure>
  );
}

/** Shows until the latest data has arrived: acting on an older version is refused by the server. */
function RefreshButton({ warehouseId }: { warehouseId: string }) {
  const client = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await client.invalidateQueries({ queryKey: warehouseKey(warehouseId) });
    setRefreshing(false);
  };
  return (
    <Button variant="outline" aria-busy={refreshing} onClick={() => void refresh()}>
      <Icon name="refresh" className={refreshing ? 'motion-safe:animate-spin' : undefined} />
      Refresh order
    </Button>
  );
}
