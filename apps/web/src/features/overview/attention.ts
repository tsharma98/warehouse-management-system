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

/** Several entries of one kind as one line. Every entry stays in `items`; nothing is dropped. */
export interface AttentionGroup extends Omit<AttentionItem, 'since' | 'to'> {
  items: AttentionItem[];
}

export type AttentionEntry = AttentionItem | AttentionGroup;

/** Undefined: this source was not read (still loading, or it failed). */
export interface AttentionSources {
  tasks?: Task[];
  exceptions?: WarehouseException[];
  /** Orders with a recorded hold, and orders being cancelled. */
  orders?: Order[];
  planning?: PlanningReport;
}

/*
 * Order of the list. It presents the approved advice (BP-32) and the severity that planning gives
 * it; it adds no rule and changes no threshold. Lower comes first:
 *   STOPPED         work that cannot continue: stopped tasks, exceptions, orders on hold, being
 *                   cancelled or without stock
 *   LIMIT_EXCEEDED  critical: a place holds more than its limit
 *   EXPIRED         critical: expired goods are still in the building
 *   EXPIRING        warning with a date: expires within the configured days
 *   LIMIT_NEAR      warning: from 85% of a limit. Usual for storage, so it never comes before the above
 *   PROJECTED       forecast: shortage, missing workers
 * Within a rank: the oldest first, then the larger amount, then the earlier demand date, then the
 * code. The same data always gives the same order.
 */
const STOPPED = 0;
const LIMIT_EXCEEDED = 1;
const EXPIRED = 2;
const EXPIRING = 3;
const LIMIT_NEAR = 4;
const PROJECTED = 5;

/** From this many entries of one kind, they become one line that opens. */
const GROUP_FROM = 3;

interface Ranked extends AttentionItem {
  rank: number;
  /** Entries with the same group can become one line. Null: always on its own. */
  group: keyof typeof GROUPS | null;
  /** Percent of a limit, or units. The larger comes first. */
  amount: number;
  demandDate?: string;
}

/** Title of a group, and what its amounts add up to. Percentages are never added. */
const GROUPS = {
  task: { title: 'tasks stopped', first: 'Oldest' },
  exception: { title: 'open exceptions', first: 'Oldest' },
  hold: { title: 'orders on hold', first: 'Earliest demand' },
  cancelling: { title: 'orders being cancelled', first: 'Earliest demand' },
  deficit: { title: 'orders without stock behind them', first: 'First' },
  over: { title: 'places above a limit', first: 'Fullest' },
  expired: { title: 'products with expired stock', first: 'Most', sum: 'expired and still in the building' },
  expiring: { title: 'products expire soon', first: 'Most', sum: 'affected' },
  near: { title: 'places at 85 to 100% of a limit', first: 'Fullest' },
  shortage: { title: 'products with a projected shortage', first: 'Most' },
} satisfies Record<string, { title: string; first: string; sum?: string }>;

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
function advice(item: PlanningReport['recommendations'][number], report: PlanningReport, covered: { exceptions: boolean; orderIds: Set<string> }): Omit<Ranked, 'since'> | null {
  const product = report.forecast.find((row) => row.skuId === item.entityId);
  const place = report.locations.find((row) => row.locationId === item.entityId);
  const base = { key: item.id, detail: item.evidence, to: item.actionHref, tone: item.severity === 'CRITICAL' ? ('bad' as const) : ('warn' as const), amount: 0, group: null };
  switch (item.rule) {
    case 'DISCREPANCY':
      return covered.exceptions ? null : { ...base, rank: STOPPED, group: 'exception', kind: 'Exception', icon: 'alert', title: 'Open exception', to: '/manager/exceptions' };
    case 'DEFICIT':
      return covered.orderIds.has(item.entityId) ? null : { ...base, rank: STOPPED, group: 'deficit', kind: 'Order', icon: 'orders', title: 'Order without stock behind it' };
    case 'CAPACITY_UNIT':
    case 'CAPACITY_WEIGHT': {
      const byWeight = item.rule === 'CAPACITY_WEIGHT';
      const percent = Number((byWeight ? place?.weightUtilizationPct : place?.unitUtilizationPct) ?? Number.NaN);
      return {
        ...base,
        rank: item.severity === 'CRITICAL' ? LIMIT_EXCEEDED : LIMIT_NEAR,
        group: item.severity === 'CRITICAL' ? 'over' : 'near',
        amount: Number.isNaN(percent) ? 0 : percent,
        kind: 'Limit',
        icon: 'location',
        title: place?.code ?? 'Location near its limit',
        detail: Number.isNaN(percent) ? item.evidence : `${percentText(percent)} of its ${byWeight ? 'weight' : 'unit'} limit, including goods on the way.`,
        to: place ? `/manager/floor-plan?location=${encodeURIComponent(place.code)}` : item.actionHref,
      };
    }
    case 'EXPIRED':
      return { ...base, rank: EXPIRED, group: 'expired', amount: Number(product?.expired ?? 0), kind: 'Expired', icon: 'history', title: product?.skuCode ?? 'Expired stock', detail: product ? `${units(Number(product.expired))} expired and still in the building.` : item.evidence, to: '/manager/inventory' };
    case 'NEAR_EXPIRY':
      return { ...base, rank: EXPIRING, group: 'expiring', amount: Number(product?.nearExpiry ?? 0), kind: 'Expiry', icon: 'history', title: product?.skuCode ?? 'Stock close to expiry', detail: product ? `${units(Number(product.nearExpiry))} expire within ${report.settings.nearExpiryDays} days.` : item.evidence, to: product ? `/manager/floor-plan?colour=product&sku=${product.skuId}` : '/manager/inventory' };
    case 'SHORTAGE':
      return { ...base, rank: PROJECTED, group: 'shortage', amount: Number(product?.shortage ?? 0), kind: 'Forecast', icon: 'chart', title: product ? `${product.skuCode}: ${product.shortage} short` : 'Projected shortage', detail: product ? `${product.forecastUnits} forecast and ${product.unbackedBacklog} on orders without stock, ${product.available} available.` : item.evidence, to: '/manager/planning' };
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
export function buildAttention(sources: AttentionSources): { entries: AttentionEntry[]; missing: string[] } {
  const ranked: Ranked[] = [];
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
      group: 'task',
      amount: 0,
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
      group: 'exception',
      amount: 0,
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
    const cancelling = order.lifecycle === 'CANCELLING';
    ranked.push({ rank: STOPPED, group: cancelling ? 'cancelling' : 'hold', amount: 0, demandDate: order.demandDate, key: `order-${order.id}`, kind: cancelling ? 'Cancelling' : 'On hold', tone: 'warn', icon: 'orders', title: order.code, detail: orderState(order), to: orderLink(order.id), since: null });
  }
  const fullest = new Map<string, Ranked>();
  for (const item of sources.planning?.recommendations ?? []) {
    const entry = advice(item, sources.planning!, { exceptions: sources.exceptions !== undefined, orderIds: new Set(orders.keys()) });
    if (!entry) continue;
    if (entry.group !== 'over' && entry.group !== 'near') ranked.push({ ...entry, since: null });
    // One place, one entry: its tighter limit. Both limits are shown where the entry leads.
    else if (entry.amount > (fullest.get(item.entityId)?.amount ?? -1)) fullest.set(item.entityId, { ...entry, since: null });
  }
  ranked.push(...fullest.values());

  const missing = [
    ['tasks', sources.tasks],
    ['exceptions', sources.exceptions],
    ['orders', sources.orders],
    ['limits, expiry and planning', sources.planning],
  ].flatMap(([name, source]) => (source === undefined ? [name as string] : []));
  // Entries without a recorded time come after those with one.
  const time = ({ since }: AttentionItem) => (since === null ? Number.MAX_SAFE_INTEGER : Date.parse(since));
  ranked.sort((a, b) => a.rank - b.rank || time(a) - time(b) || b.amount - a.amount || (a.demandDate ?? '').localeCompare(b.demandDate ?? '') || natural.compare(a.title, b.title) || a.key.localeCompare(b.key));
  return { entries: grouped(ranked), missing };
}

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** A group stands where its first entry stood, so grouping never moves a problem down. */
function grouped(ranked: Ranked[]): AttentionEntry[] {
  const entries: AttentionEntry[] = [];
  const done = new Set<string>();
  for (const entry of ranked) {
    const same = entry.group === null ? [] : ranked.filter((other) => other.group === entry.group);
    if (entry.group === null || same.length < GROUP_FROM) {
      entries.push(plain(entry));
      continue;
    }
    if (done.has(entry.group)) continue;
    done.add(entry.group);
    const { title, first, ...rest } = GROUPS[entry.group];
    const total = 'sum' in rest ? `${units(same.reduce((sum, other) => sum + other.amount, 0))} ${rest.sum}. ` : '';
    const names = same.slice(0, 3).map((other) => other.title).join(', ');
    entries.push({
      key: `group-${entry.group}`,
      kind: entry.kind,
      tone: same.some((other) => other.tone === 'bad') ? 'bad' : entry.tone,
      icon: entry.group === 'task' ? 'tasks' : entry.icon,
      title: `${same.length} ${title}`,
      detail: `${total}${first}: ${names}${same.length > 3 ? ', …' : '.'}`,
      items: same.map(plain),
    });
  }
  return entries;
}

const plain = ({ key, kind, tone, icon, title, detail, to, since }: Ranked): AttentionItem => ({ key, kind, tone, icon, title, detail, to, since });
