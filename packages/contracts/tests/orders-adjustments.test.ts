import { describe, it, expect } from 'vitest';
import { createOrderSchema, lossAdjustmentSchema, gainAdjustmentSchema, reconcileAdjustmentSchema, orderListQuerySchema, orderListSchema } from '../src/index.js';
const id = '9a49e8b5-a01a-4870-a2df-4877fd8727d6';
describe('order and adjustment command boundaries', () => {
    it('normalizes order codes and preserves repeated SKU lines for aggregate planning', () => { expect(createOrderSchema.parse({ code: ' order ', lines: [{ skuId: id, quantity: 2 }, { skuId: id, quantity: 3 }] })).toEqual({ code: 'ORDER', lines: [{ skuId: id, quantity: 2 }, { skuId: id, quantity: 3 }] }); });
    it.each([0, -1, 1.5, 2147483648])('rejects invalid order quantities %s', quantity => { expect(createOrderSchema.safeParse({ code: 'A', lines: [{ skuId: id, quantity }] }).success).toBe(false); });
    it('rejects empty orders and unknown injected state fields', () => { expect(createOrderSchema.safeParse({ code: 'A', lines: [] }).success).toBe(false); expect(createOrderSchema.safeParse({ code: 'A', lines: [{ skuId: id, quantity: 1 }], lifecycle: 'RESERVED' }).success).toBe(false); });
    it('requires an observed version and reason for loss', () => { expect(lossAdjustmentSchema.safeParse({ balanceId: id, quantity: 2, reason: 'loss' }).success).toBe(false); expect(lossAdjustmentSchema.safeParse({ balanceId: id, expectedVersion: 1, quantity: 2, reason: ' ' }).success).toBe(false); });
    it('requires discovery provenance but allows unknown receipt age and expiry', () => { expect(gainAdjustmentSchema.safeParse({ skuId: id, locationId: id, quantity: 1, batchCode: 'B', expiryDate: null, receivedAt: null, discoveredAt: '2026-12-14T00:00:00Z', reason: 'found' }).success).toBe(true); });
    it('requires a verified physical quantity when reconciling', () => { expect(reconcileAdjustmentSchema.safeParse({ exceptionId: id, balanceId: id, expectedVersion: 1, reason: 'checked' }).success).toBe(false); });
});

describe('order list boundaries (FRV-03)', () => {
    it('uses the established pagination defaults and parses recorded-hold/lifecycle/code filters', () => {
        expect(orderListQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
        expect(orderListQuerySchema.parse({ limit: '200', offset: '200', held: 'false', lifecycle: 'CANCELLING', q: ' old ' })).toEqual({ limit: 200, offset: 200, held: false, lifecycle: 'CANCELLING', q: 'old' });
    });
    it('requires page metadata on responses', () => {
        expect(orderListSchema.safeParse({ items: [] }).success).toBe(false);
        expect(orderListSchema.parse({ items: [], page: { limit: 50, offset: 0, total: 0 } }).page.total).toBe(0);
    });
});
