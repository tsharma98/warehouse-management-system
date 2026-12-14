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
    locations: [
      { locationId: 'a1', code: 'A1', unitUtilizationPct: '120.00', weightUtilizationPct: null },
      { locationId: 'b2', code: 'B2', unitUtilizationPct: '88.00', weightUtilizationPct: '100.00' },
    ],
  }) as unknown as PlanningReport;
const none = { tasks: [], exceptions: [], orders: [], planning: report([]) };

describe('what needs attention', () => {
  it('is empty only when every source was read', () => {
    expect(buildAttention(none)).toEqual({ entries: [], missing: [] });
    expect(buildAttention({ ...none, orders: undefined }).missing).toEqual(['orders']);
    expect(buildAttention({}).missing).toHaveLength(4);
  });

  it('ranks stopped work, then broken limits, expired goods, warnings and the forecast; the oldest first', () => {
    const { entries } = buildAttention({
      tasks: [task('t1')],
      exceptions: [exception('e1', { unidentified: { remaining: 3 } })],
      orders: [order('so-1')],
      planning: report([advice('SHORTAGE', 'rice'), advice('NEAR_EXPIRY', 'rice'), advice('CAPACITY_WEIGHT', 'b2'), advice('EXPIRED', 'rice', 'CRITICAL'), advice('CAPACITY_UNIT', 'a1', 'CRITICAL')]),
    });
    expect(entries.map((entry) => entry.key)).toEqual(['exception-e1', 'task-t1', 'order-so-1', 'CAPACITY_UNIT/a1', 'EXPIRED/rice', 'NEAR_EXPIRY/rice', 'CAPACITY_WEIGHT/b2', 'SHORTAGE/rice']);
    expect(entries[6]).toMatchObject({ title: 'B2', detail: '100% of its weight limit, including goods on the way.', to: '/manager/floor-plan?location=B2' });
    expect(entries[7]).toMatchObject({ title: 'RICE: 5 short', detail: '9 forecast and 4 on orders without stock, 8 available.' });
  });

  it('shows a problem once, however many sources report it', () => {
    const { entries } = buildAttention({
      tasks: [task('t1', { type: 'PICK', inbound: null, outbound: { orderId: 'so-1', orderCode: 'SO-1' } }), task('running', { status: 'IN_PROGRESS' })],
      exceptions: [exception('e1', { task: { id: 't1' } })],
      orders: [order('so-1'), order('so-1')],
      planning: report([advice('DISCREPANCY', 'e1'), advice('DEFICIT', 'so-1', 'CRITICAL')]),
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ title: 'Pick MILK', detail: 'SO-1. “Crushed” 10 units left. On hold: Not enough stock.', to: '/manager/orders/so-1' });
  });

  it('keeps the planning copy of an exception when the exceptions themselves could not be read', () => {
    expect(buildAttention({ ...none, exceptions: undefined, planning: report([advice('DISCREPANCY', 'e1')]) }).entries).toHaveLength(1);
  });

  it('says what is left to do for a cancellation', () => {
    const cancelling = order('so-2', { lifecycle: 'CANCELLING', holdReason: null, lines: [{ custody: 4 }] });
    expect(buildAttention({ ...none, orders: [cancelling] }).entries[0]).toMatchObject({ kind: 'Cancelling', detail: '4 units still to return or record as lost.' });
  });

  it('names one place once, at its tighter limit', () => {
    const { entries } = buildAttention({ ...none, planning: report([advice('CAPACITY_UNIT', 'b2'), advice('CAPACITY_WEIGHT', 'b2')]) });
    expect(entries.map((entry) => entry.detail)).toEqual(['100% of its weight limit, including goods on the way.']);
  });

  it('never buries expired goods under places near a limit, and keeps every entry of a group', () => {
    const { entries } = buildAttention({ ...none, planning: busy() });
    expect(entries.map((entry) => [entry.title, 'items' in entry ? entry.items.length : 1])).toEqual([
      ['4 products with expired stock', 4],
      ['51 places at 85 to 100% of a limit', 51],
    ]);
    expect(entries[0]).toMatchObject({ tone: 'bad', detail: '10 units expired and still in the building. Most: SKU-4, SKU-3, SKU-2, …' });
    expect(entries[1]).toMatchObject({ detail: 'Fullest: L-51, L-50, L-49, …' });
  });

  it('gives the same list whatever order the sources answer in', () => {
    const planning = busy();
    const turned = { ...planning, recommendations: [...planning.recommendations].reverse() };
    const orders = [order('so-10', { demandDate: '2026-12-16' }), order('so-9', { demandDate: '2026-12-16' }), order('so-1', { demandDate: '2026-12-20' })];
    const first = buildAttention({ ...none, orders, planning });
    expect(buildAttention({ ...none, orders: [...orders].reverse(), planning: turned })).toEqual(first);
    expect(first.entries[0]).toMatchObject({ title: '3 orders on hold', items: [{ title: 'SO-9' }, { title: 'SO-10' }, { title: 'SO-1' }] });
  });

  it('keeps two of a kind as two lines, and stopped work before everything else', () => {
    const { entries } = buildAttention({ ...none, orders: [order('so-1'), order('so-2')], planning: busy() });
    expect(entries.slice(0, 3).map((entry) => entry.title)).toEqual(['SO-1', 'SO-2', '4 products with expired stock']);
  });
});

/** 51 places near a limit, named before the expired goods, as in the large test warehouse. */
function busy(): PlanningReport {
  const places = Array.from({ length: 51 }, (_, index) => ({ locationId: `l${index + 1}`, code: `L-${index + 1}`, unitUtilizationPct: String(85 + (index + 1) / 10), weightUtilizationPct: null }));
  const products = [1, 2, 3, 4].map((number) => ({ skuId: `s${number}`, skuCode: `SKU-${number}`, expired: String(number), nearExpiry: '0' }));
  return { ...report([...places.map((place) => advice('CAPACITY_UNIT', place.locationId)), ...products.map((product) => advice('EXPIRED', product.skuId, 'CRITICAL'))]), locations: places, forecast: products } as unknown as PlanningReport;
}
