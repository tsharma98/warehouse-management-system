import type { Order, PlanningReport, Task, WarehouseException } from '@wms/contracts';
import type { IconName } from '@/components/icons';
import type { Tone } from '@/components/tone';
import { humanize } from '@/lib/labels';
import { percentText, units } from '../floor-plan/load';
import { orderUnits } from '../orders/data';
import { EXCEPTION_TYPE_LABELS, TASK_TYPE_ICONS, TASK_TYPE_LABELS } from '../tasks/data';

export interface AttentionItem {
  key: string;
  kind: string;
  tone: Tone;
  icon: IconName;
  title: string;
  detail: string;
  to: string;
  since: string | null;
}

/** Undefined: this source was not read (still loading, or it failed). */
export interface AttentionSources {
  tasks?: Task[];
  exceptions?: WarehouseException[];
  /** Orders with a recorded hold, and orders being cancelled. */
  orders?: Order[];
  planning?: PlanningReport;
}

// Lower comes first: work that cannot continue, limits, expiry, then projections.
const STOPPED = 0;
const LIMIT_EXCEEDED = 1;
const LIMIT_NEAR = 2;
const EXPIRED = 3;
const EXPIRING = 4;
const PROJECTED = 5;

const orderLink = (id: string) => `/manager/orders/${id}`;

function orderState(order: Order): string {
  const parts: string[] = [];
  if (order.lifecycle === 'CANCELLING') {
    const picked = orderUnits(order).picked;
    parts.push(picked > 0 ? `${units(picked)} still to return or record as lost.` : 'Cancellation is not finished.');
  }
  if (order.holdReason) parts.push(`On hold: ${order.holdReason}`);
  return parts.join(' ');
}

/** Planning advice in figures. Null for advice another source already covers. */
function advice(item: PlanningReport['recommendations'][number], report: PlanningReport, covered: { exceptions: boolean; orderIds: Set<string> }): (Omit<AttentionItem, 'since'> & { rank: number }) | null {
  const product = report.forecast.find((row) => row.skuId === item.entityId);
  const place = report.locations.find((row) => row.locationId === item.entityId);
  const base = { key: item.id, detail: item.evidence, to: item.actionHref, tone: item.severity === 'CRITICAL' ? ('bad' as const) : ('warn' as const) };
  switch (item.rule) {
    case 'DISCREPANCY':
      return covered.exceptions ? null : { ...base, rank: STOPPED, kind: 'Exception', icon: 'alert', title: 'Open exception', to: '/manager/exceptions' };
    case 'DEFICIT':
      return covered.orderIds.has(item.entityId) ? null : { ...base, rank: STOPPED, kind: 'Order', icon: 'orders', title: 'Order without stock behind it' };
    case 'CAPACITY_UNIT':
    case 'CAPACITY_WEIGHT': {
      const byWeight = item.rule === 'CAPACITY_WEIGHT';
      const percent = Number((byWeight ? place?.weightUtilizationPct : place?.unitUtilizationPct) ?? Number.NaN);
      return {
        ...base,
        rank: item.severity === 'CRITICAL' ? LIMIT_EXCEEDED : LIMIT_NEAR,
        kind: 'Limit',
        icon: 'location',
        title: place?.code ?? 'Location near its limit',
        detail: Number.isNaN(percent) ? item.evidence : `${percentText(percent)} of its ${byWeight ? 'weight' : 'unit'} limit, including goods on the way.`,
        to: place ? `/manager/floor-plan?location=${encodeURIComponent(place.code)}` : item.actionHref,
      };
    }
    case 'EXPIRED':
      return { ...base, rank: EXPIRED, kind: 'Expired', icon: 'history', title: product?.skuCode ?? 'Expired stock', detail: product ? `${units(Number(product.expired))} expired and still in the building.` : item.evidence, to: '/manager/inventory' };
    case 'NEAR_EXPIRY':
      return { ...base, rank: EXPIRING, kind: 'Expiry', icon: 'history', title: product?.skuCode ?? 'Stock close to expiry', detail: product ? `${units(Number(product.nearExpiry))} expire within ${report.settings.nearExpiryDays} days.` : item.evidence, to: product ? `/manager/floor-plan?colour=product&sku=${product.skuId}` : '/manager/inventory' };
    case 'SHORTAGE':
      return { ...base, rank: PROJECTED, kind: 'Forecast', icon: 'chart', title: product ? `${product.skuCode}: ${product.shortage} short` : 'Projected shortage', detail: product ? `${product.forecastUnits} forecast and ${product.unbackedBacklog} on orders without stock, ${product.available} available.` : item.evidence, to: '/manager/planning' };
    case 'LABOUR_GAP':
      return { ...base, rank: PROJECTED, kind: 'Forecast', icon: 'user', title: 'Not enough workers planned', to: '/manager/planning' };
    default:
      return { ...base, rank: PROJECTED, kind: 'Advice', icon: 'info', title: humanize(item.rule) };
  }
}

/**
 * One ranked list of what waits for a manager. A problem that several sources report appears once,
 * at the entry where it is solved; `missing` names the sources that could not be used, because an
 * empty list is only good news when everything was read.
 */
export function buildAttention(sources: AttentionSources): { items: AttentionItem[]; missing: string[] } {
  const ranked: (AttentionItem & { rank: number })[] = [];
  const orders = new Map(sources.orders?.map((order) => [order.id, order]));
  const handled = new Set<string>();
  const withOrder = (detail: string, orderId: string | undefined): string => {
    const order = orderId === undefined ? undefined : orders.get(orderId);
    if (!order) return detail;
    handled.add(order.id);
    return `${detail} ${orderState(order)}`.trim();
  };

  const stopped = (sources.tasks ?? []).filter((task) => task.status === 'EXCEPTION');
  for (const task of stopped) {
    const reference = task.outbound?.orderCode ?? task.inbound?.orderCode;
    ranked.push({
      rank: STOPPED,
      key: `task-${task.id}`,
      kind: 'Task stopped',
      tone: 'warn',
      icon: TASK_TYPE_ICONS[task.type],
      title: [TASK_TYPE_LABELS[task.type], task.sku?.code].filter(Boolean).join(' '),
      detail: withOrder([reference ? `${reference}.` : null, task.openException?.note ? `“${task.openException.note}”` : null, `${units(task.remaining)} left.`].filter(Boolean).join(' '), task.outbound?.orderId),
      to: task.outbound ? orderLink(task.outbound.orderId) : '/manager/tasks?status=EXCEPTION',
      since: task.openException?.createdAt ?? task.updatedAt,
    });
  }
  const stoppedIds = new Set(stopped.map((task) => task.id));
  for (const exception of sources.exceptions ?? []) {
    if (exception.task && stoppedIds.has(exception.task.id)) continue;
    const note = typeof exception.observed?.note === 'string' ? `“${exception.observed.note}”` : null;
    const origin = exception.inboundOrder?.code ?? exception.outboundOrder?.code;
    const place = exception.location?.code ?? exception.balance?.locationCode;
    ranked.push({
      rank: STOPPED,
      key: `exception-${exception.id}`,
      kind: 'Exception',
      tone: 'warn',
      icon: 'alert',
      title: exception.unidentified ? `${units(exception.unidentified.remaining)} unidentified` : (EXCEPTION_TYPE_LABELS[exception.type] ?? humanize(exception.type)),
      detail: withOrder([origin ? `${origin}.` : null, place ? `At ${place}.` : null, note].filter(Boolean).join(' '), exception.outboundOrder?.id),
      to: '/manager/exceptions',
      since: exception.createdAt,
    });
  }
  for (const order of orders.values()) {
    if (handled.has(order.id)) continue;
    ranked.push({ rank: STOPPED, key: `order-${order.id}`, kind: order.lifecycle === 'CANCELLING' ? 'Cancelling' : 'On hold', tone: 'warn', icon: 'orders', title: order.code, detail: orderState(order), to: orderLink(order.id), since: null });
  }
  for (const item of sources.planning?.recommendations ?? []) {
    const entry = advice(item, sources.planning!, { exceptions: sources.exceptions !== undefined, orderIds: new Set(orders.keys()) });
    if (entry) ranked.push({ ...entry, since: null });
  }

  const missing = [
    ['tasks', sources.tasks],
    ['exceptions', sources.exceptions],
    ['orders', sources.orders],
    ['limits, expiry and planning', sources.planning],
  ].flatMap(([name, source]) => (source === undefined ? [name as string] : []));
  // Oldest first within a rank; entries without a recorded time keep their order, after those with one.
  const time = ({ since }: AttentionItem) => (since === null ? Number.MAX_SAFE_INTEGER : Date.parse(since));
  ranked.sort((a, b) => a.rank - b.rank || time(a) - time(b));
  return { items: ranked.map(({ rank: _rank, ...item }) => item), missing };
}
