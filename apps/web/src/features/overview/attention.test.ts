import type { Order, PlanningReport, Task, WarehouseException } from '@wms/contracts';
import { describe, expect, it } from 'vitest';
import { buildAttention } from './attention';

const task = (id: string, over: object = {}) =>
  ({ id, type: 'RECEIPT', status: 'EXCEPTION', sku: { code: 'MILK' }, remaining: 10, inbound: { orderCode: 'PO-1' }, outbound: null, openException: { note: 'Crushed', createdAt: '2026-12-15T10:00:00.000Z' }, updatedAt: '2026-12-15T10:00:00.000Z', ...over }) as unknown as Task;
const exception = (id: string, over: object = {}) =>
  ({ id, type: 'TASK_DISCREPANCY', task: null, inboundOrder: null, outboundOrder: null, location: null, balance: null, observed: null, unidentified: null, createdAt: '2026-12-15T09:00:00.000Z', ...over }) as unknown as WarehouseException;
const order = (id: string, over: object = {}) => ({ id, code: id.toUpperCase(), lifecycle: 'OPEN', holdReason: 'Not enough stock.', lines: [], ...over }) as unknown as Order;
const advice = (rule: string, entityId = 'x', severity = 'WARNING') => ({ id: `${rule}/${entityId}`, rule, entityId, severity, evidence: 'evidence', recommendation: 'do it', actionHref: '/manager/planning' });
const report = (recommendations: object[]) =>
  ({
    recommendations,
    settings: { nearExpiryDays: 7 },
    forecast: [{ skuId: 'rice', skuCode: 'RICE', nearExpiry: '12', expired: '3', shortage: '5', forecastUnits: '9', unbackedBacklog: '4', available: '8' }],
    locations: [{ locationId: 'b2', code: 'B2', unitUtilizationPct: '20.00', weightUtilizationPct: '100.00' }],
  }) as unknown as PlanningReport;
const none = { tasks: [], exceptions: [], orders: [], planning: report([]) };

describe('what needs attention', () => {
  it('is empty only when every source was read', () => {
    expect(buildAttention(none)).toEqual({ items: [], missing: [] });
    expect(buildAttention({ ...none, orders: undefined }).missing).toEqual(['orders']);
    expect(buildAttention({}).missing).toHaveLength(4);
  });

  it('ranks stopped work, then limits, expiry and the forecast; the oldest first', () => {
    const { items } = buildAttention({
      tasks: [task('t1')],
      exceptions: [exception('e1', { unidentified: { remaining: 3 } })],
      orders: [order('so-1')],
      planning: report([advice('SHORTAGE', 'rice'), advice('NEAR_EXPIRY', 'rice'), advice('CAPACITY_WEIGHT', 'b2'), advice('EXPIRED', 'rice', 'CRITICAL'), advice('CAPACITY_UNIT', 'b2', 'CRITICAL')]),
    });
    expect(items.map((item) => item.key)).toEqual(['exception-e1', 'task-t1', 'order-so-1', 'CAPACITY_UNIT/b2', 'CAPACITY_WEIGHT/b2', 'EXPIRED/rice', 'NEAR_EXPIRY/rice', 'SHORTAGE/rice']);
    expect(items[4]).toMatchObject({ title: 'B2', detail: '100% of its weight limit, including goods on the way.', to: '/manager/floor-plan?location=B2' });
    expect(items[7]).toMatchObject({ title: 'RICE: 5 short', detail: '9 forecast and 4 on orders without stock, 8 available.' });
  });

  it('shows a problem once, however many sources report it', () => {
    const { items } = buildAttention({
      tasks: [task('t1', { type: 'PICK', inbound: null, outbound: { orderId: 'so-1', orderCode: 'SO-1' } }), task('running', { status: 'IN_PROGRESS' })],
      exceptions: [exception('e1', { task: { id: 't1' } })],
      orders: [order('so-1'), order('so-1')],
      planning: report([advice('DISCREPANCY', 'e1'), advice('DEFICIT', 'so-1', 'CRITICAL')]),
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Pick MILK', detail: 'SO-1. “Crushed” 10 units left. On hold: Not enough stock.', to: '/manager/orders/so-1' });
  });

  it('keeps the planning copy of an exception when the exceptions themselves could not be read', () => {
    expect(buildAttention({ ...none, exceptions: undefined, planning: report([advice('DISCREPANCY', 'e1')]) }).items).toHaveLength(1);
  });

  it('says what is left to do for a cancellation', () => {
    const cancelling = order('so-2', { lifecycle: 'CANCELLING', holdReason: null, lines: [{ custody: 4 }] });
    expect(buildAttention({ ...none, orders: [cancelling] }).items[0]).toMatchObject({ kind: 'Cancelling', detail: '4 units still to return or record as lost.' });
  });
});
