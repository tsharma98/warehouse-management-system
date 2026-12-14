import type { Order } from '@wms/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Icon } from '@/components/icons';
import { Badge, CodeLink, Disclosure, ErrorMessage, Facts, Loading, Notice, PageHeader, Panel } from '@/components/page';
import { Button } from '@/components/ui/button';
import { NumTD, QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { ORDER_LABELS, ORDER_TONES, PACKAGE_LABELS } from '@/lib/labels';
import { FulfilmentPanel } from '../outbound/FulfilmentPanel';
import { CancelOrder, RecoveryTools } from '../outbound/RecoveryTools';
import { REVALIDATE, useOrderCommand } from '../outbound/useOrderCommand';
import { useLocationDetail, warehouseKey } from '../setup/data';
import { EXCEPTION_TYPE_LABELS } from '../tasks/data';
import { reachedStep, useOrder, useOutbound } from './data';
import { CancellationSummary, OrderHistory, OrderProgress } from './OrderProgress';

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
  const command = useOrderCommand(warehouseId, userId, order);
  const pack = outbound.data?.package;
  const step = reachedStep(order, pack?.status);
  const cancellable = !['CANCELLED', 'CANCELLING', 'DISPATCHED'].includes(order.lifecycle);

  const act = (action: 'reserve' | 'reallocate' | 'revalidate', label: string) => void command.send(`/${action}`, { expectedVersion: order.version }, label);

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
              <Button variant="outline" disabled={command.locked} title="Check again that the reserved stock is still eligible (not expired, frozen or blocked)" onClick={() => act('revalidate', REVALIDATE)}>
                Revalidate
              </Button>
            ) : null}
            {order.lifecycle === 'RESERVED' ? (
              <Button variant="outline" disabled={command.locked} title="Replace the reservation with stock that is eligible now" onClick={() => act('reallocate', 'Reallocate order')}>
                Reallocate
              </Button>
            ) : null}
            {order.lifecycle === 'OPEN' ? (
              <>
                {command.locked ? (
                  <Button variant="outline" disabled>
                    <Icon name="edit" />
                    Edit
                  </Button>
                ) : (
                  <Button asChild variant="outline">
                    <Link to={`/manager/orders/${order.id}/edit`}>
                      <Icon name="edit" />
                      Edit
                    </Link>
                  </Button>
                )}
                <Button disabled={command.locked} onClick={() => act('reserve', 'Allocate order')}>
                  Allocate
                </Button>
              </>
            ) : null}
          </>
        }
      />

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

      {step === null ? <CancellationSummary warehouseId={warehouseId} order={order} outbound={outbound.data} /> : <OrderProgress order={order} step={step} />}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <FulfilmentPanel warehouseId={warehouseId} userId={userId} order={order} outbound={outbound} command={command} />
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
          {['CANCELLING', 'RELEASED'].includes(order.lifecycle) && outbound.data ? <RecoveryTools warehouseId={warehouseId} order={order} outbound={outbound.data} command={command} /> : null}
          <Lineage order={order} />
        </div>
        <div className="min-w-0 space-y-5">
          <Panel title="Package">
            {pack ? (
              <Facts
                items={[
                  // Goods of a cancelled order go back: "Needs packing" would be wrong.
                  ['Status', step === null && pack.status === 'REPACK_REQUIRED' ? 'Not to be packed' : (PACKAGE_LABELS[pack.status] ?? pack.status)],
                  ['Code', <span key="code" className="break-all font-mono text-xs">{pack.code}</span>],
                  ['Packed', pack.packSeq === 0 ? 'Not yet' : pack.packSeq === 1 ? 'Once' : `${pack.packSeq} times`],
                  ['Packing at', <LocationCode key="packing" warehouseId={warehouseId} locationId={outbound.data?.packingLocationId} />],
                  ['Staging at', <LocationCode key="staging" warehouseId={warehouseId} locationId={pack.stagingLocationId} />],
                  pack.shipmentRef ? ['Shipment', <span key="ref" className="break-all font-mono text-xs">{pack.shipmentRef}</span>] : null,
                ]}
              />
            ) : (
              <p className="text-sm text-muted-foreground">The package is created when the order is released.</p>
            )}
          </Panel>
          {cancellable ? <CancelOrder order={order} command={command} /> : null}
          <OrderHistory warehouseId={warehouseId} orderId={order.id} timezone={timezone} />
        </div>
      </div>
    </div>
  );
}

/** The code of one location, also when it is switched off by now. */
function LocationCode({ warehouseId, locationId }: { warehouseId: string; locationId: string | null | undefined }) {
  const location = useLocationDetail(warehouseId, locationId ?? undefined);
  if (!locationId) return '—';
  return location.data?.code ?? (location.isError ? 'Could not be read' : '…');
}

const exceptionText = (observed: Record<string, unknown> | null): string =>
  typeof observed?.note === 'string' ? observed.note : typeof observed?.reason === 'string' ? observed.reason : 'Awaiting verified resolution.';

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
