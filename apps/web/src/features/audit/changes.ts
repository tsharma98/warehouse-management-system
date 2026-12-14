import type { AuditEvent } from '@wms/contracts';
import { formatKg } from '@/lib/form-values';
import { CONDITION_LABELS, humanize, ORDER_LABELS } from '@/lib/labels';
import { EXCEPTION_TYPE_LABELS, formatDateTime, RESOLUTION_LABELS, TASK_STATUS_LABELS, TASK_TYPE_LABELS } from '../tasks/data';

/**
 * Turns an audit event's recorded `before` and `after` into field changes a manager can read. It
 * only describes what was recorded: a field missing from `after` is left out (the command did not
 * record it), never reported as removed. The raw record stays available beside it.
 */
export interface FieldChange {
  label: string;
  /** Undefined when the earlier value was not recorded, so "added" is never claimed for it. */
  before: string | undefined;
  after: string;
}

export interface ChangeContext {
  /** Codes and names of records by id. */
  names: ReadonlyMap<string, string>;
  timezone?: string;
}

const FIELD_LABELS: Record<string, string> = {
  // Commitment buckets (ARCHITECTURE: Q = S + F + D + H + R).
  q: 'Committed in total',
  s: 'Reserved in storage',
  f: 'Picked, in custody',
  d: 'Deficit',
  h: 'Dispatched',
  r: 'Released',
  assignee: 'Assignee',
  assigneeUserId: 'Assignee',
  receiptAssigneeUserId: 'Receiver',
  skuId: 'SKU',
  orderId: 'Order',
  taskId: 'Task',
  inboundOrderId: 'Inbound expectation',
  unitWeightG: 'Unit weight',
  maxWeightG: 'Maximum weight',
  packSeq: 'Times packed',
  shipmentRef: 'Shipment',
  noMovement: 'No unrecorded movement',
  upliftPct: 'Uplift %',
  unitCostSnapshot: 'Unit cost then',
  movementIds: 'Stock movements',
};

const ACTION_LABELS: Record<string, string> = {
  'order.reserve': 'Order allocated',
  'order.held': 'Order put on hold',
  'order.create': 'Order created',
  'order.edit': 'Order edited',
  'order.release': 'Order released',
  'order.cancel-request': 'Cancellation requested',
  'order.cancelled': 'Order cancelled',
  'order.recover': 'Goods recovered from order',
  'commitment.create': 'Stock committed to order',
  'commitment.s-to-f': 'Reserved stock picked',
  'commitment.s-to-r': 'Reservation released',
  'commitment.f-to-h': 'Picked stock dispatched',
  'commitment.f-to-r': 'Picked stock returned',
  'task.create': 'Task created',
  'outbound.task-create': 'Task created',
  'task.start': 'Task started',
  'task.confirm': 'Work confirmed',
  'task.assign': 'Task assigned',
  'task.cancel': 'Task cancelled',
  'task.close-short': 'Task closed short',
  'task.stop-request': 'Worker asked to stop',
  'task.acknowledge-stop': 'Stop acknowledged',
  'task.report-exception': 'Problem reported',
  'outbound.reconcile-task': 'Task remainder reconciled',
  'outbound.revalidate': 'Order backing checked',
  'order.revalidate': 'Order backing checked',
  'exception.create': 'Exception opened',
  'exception.resolve': 'Exception resolved',
  'exception.identify': 'Unidentified goods identified',
  'exception.remove-unidentified': 'Unidentified goods removed',
  'stock.remove': 'Goods removed',
  'inbound.create': 'Inbound expectation created',
  'inbound.close': 'Inbound expectation closed',
  'package.pack': 'Package packed',
  'package.dispatch': 'Package dispatched',
  'adjustment.loss': 'Physical loss recorded',
  'adjustment.gain': 'Physical gain recorded',
  'adjustment.reconcile': 'Adjustment reconciled',
  'adjustment.freeze': 'Stock frozen',
  'adjustment.deficit': 'Order left without stock',
  'planning.configured': 'Planning settings changed',
  'planning.synthetic-history-replaced': 'Synthetic demo history replaced',
};

export const actionLabel = (action: string): string => ACTION_LABELS[action] ?? humanize(action);

/** Identity and concurrency fields: shown in the technical record only. */
const TECHNICAL = new Set(['id', 'version']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

type Values = Record<string, unknown>;
const isObject = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);

/** camelCase → "Camel case", without a trailing "Id". */
function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? humanize(key.replace(/(Id)$/, '').replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2'));
}

/** Nested plain objects become "Spatial: aisle" style fields; arrays stay one value. */
function flatten(values: Values, prefix = ''): Map<string, { label: string; key: string; value: unknown }> {
  const fields = new Map<string, { label: string; key: string; value: unknown }>();
  for (const [key, value] of Object.entries(values)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const label = prefix ? `${fieldLabel(prefix)}: ${fieldLabel(key).toLowerCase()}` : fieldLabel(key);
    if (!prefix && isObject(value)) for (const [nested, field] of flatten(value, path)) fields.set(nested, field);
    else fields.set(path, { label, key, value });
  }
  return fields;
}

function enumLabel(key: string, value: string, entityType: string): string | undefined {
  const labels: Record<string, string> | undefined = {
    lifecycle: ORDER_LABELS,
    condition: CONDITION_LABELS,
    recoveryCondition: CONDITION_LABELS,
    outcome: RESOLUTION_LABELS,
    status: entityType === 'task' ? TASK_STATUS_LABELS : {},
    type: entityType === 'task' ? TASK_TYPE_LABELS : EXCEPTION_TYPE_LABELS,
    purpose: {},
    disposition: {},
    reportedByRole: {},
  }[key];
  return labels && (labels[value] ?? humanize(value));
}

function formatValue(key: string, value: unknown, entityType: string, context: ChangeContext): string {
  if (value === null || value === undefined || value === '') return key.toLowerCase().includes('assignee') ? 'Unassigned' : 'None';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return key.endsWith('WeightG') ? formatKg(value) : String(value);
  if (typeof value === 'string') {
    if (UUID.test(value)) return context.names.get(value) ?? `${value.slice(0, 8)}…`;
    if (DATE_TIME.test(value)) return formatDateTime(value, context.timezone);
    return enumLabel(key, value, entityType) ?? value;
  }
  if (Array.isArray(value)) return formatList(key, value, entityType, context);
  return JSON.stringify(value);
}

const LINE_STATES = [
  ['storage', 'reserved'],
  ['custody', 'picked'],
  ['dispatched', 'dispatched'],
  ['deficit', 'without stock'],
  ['invalidBacking', 'no longer eligible'],
] as const;

function formatList(key: string, list: unknown[], entityType: string, context: ChangeContext): string {
  if (list.length === 0) return 'None';
  if (key === 'lines') {
    const lines = list.filter(isObject).map((line) => {
      const sku = typeof line.skuCode === 'string' ? line.skuCode : formatValue('skuId', line.skuId, entityType, context);
      const states = LINE_STATES.flatMap(([state, label]) => (typeof line[state] === 'number' && line[state] > 0 ? [`${line[state]} ${label}`] : []));
      return `${sku} × ${formatValue('quantity', line.quantity ?? line.expectedQuantity, entityType, context)}${states.length > 0 ? ` (${states.join(', ')})` : ''}`;
    });
    return lines.join(', ');
  }
  if (list.some(isObject) || key === 'movementIds') return `${list.length} ${list.length === 1 ? 'entry' : 'entries'}`;
  return list.map((item) => formatValue(key, item, entityType, context)).join(', ');
}

/** Every recorded field that is new or different, in recorded order. */
export function fieldChanges(event: Pick<AuditEvent, 'entityType' | 'before' | 'after' | 'reason'>, context: ChangeContext): FieldChange[] {
  if (!isObject(event.after)) return [];
  const before = isObject(event.before) ? flatten(event.before) : new Map<string, { value: unknown }>();
  const changes: (FieldChange & { rank: number })[] = [];
  for (const [path, { label, key, value }] of flatten(event.after)) {
    if (TECHNICAL.has(path)) continue;
    // The reason has its own column.
    if (path === 'reason' && value === event.reason) continue;
    const earlier = before.get(path);
    if (earlier && JSON.stringify(earlier.value) === JSON.stringify(value)) continue;
    // "Nothing" on a newly recorded field says nothing.
    if (!earlier && (value === null || (Array.isArray(value) && value.length === 0))) continue;
    // The empty buckets of a new commitment.
    if (!earlier && event.entityType === 'commitment' && value === 0) continue;
    const change = { label, before: earlier ? formatValue(key, earlier.value, event.entityType, context) : undefined, after: formatValue(key, value, event.entityType, context) };
    // A difference below this level of detail is left to the technical record.
    if (change.before === change.after) continue;
    const unresolved = typeof value === 'string' && UUID.test(value) && !context.names.has(value);
    changes.push({ ...change, rank: earlier ? 0 : unresolved ? 2 : 1 });
  }
  // Real changes first; ids nobody can read last.
  return changes.sort((a, b) => a.rank - b.rank).map(({ label, before: from, after }) => ({ label, before: from, after }));
}

/** The record's own code when the event carries it, otherwise a resolved name or a short id. */
export function recordName(event: Pick<AuditEvent, 'entityId' | 'before' | 'after'>, context: ChangeContext): string {
  for (const values of [event.after, event.before]) if (isObject(values) && typeof values.code === 'string') return values.code;
  return context.names.get(event.entityId) ?? `${event.entityId.slice(0, 8)}…`;
}
