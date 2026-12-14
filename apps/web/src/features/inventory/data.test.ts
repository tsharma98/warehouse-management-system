import { describe, expect, it } from 'vitest';
import type { InventorySummary, SkuStock } from '@wms/contracts';
import { stockTotals } from './data';

const sku = (values: Partial<SkuStock>): SkuStock => ({
  skuId: 's',
  skuCode: 'MILK',
  skuName: 'Milk',
  expiryTracked: false,
  physical: 0,
  byCondition: { PENDING_QC: 0, ACCEPTED: 0, QC_HOLD: 0, REJECTED: 0, DAMAGED: 0, RESTRICTED: 0 },
  restricted: 0,
  eligible: 0,
  reserved: 0,
  reservedIneligible: 0,
  available: 0,
  fulfilmentCustody: 0,
  fulfilmentCustodyExpired: 0,
  deficit: 0,
  expired: 0,
  frozen: 0,
  ...values,
});
const summary = (skus: SkuStock[], unidentified = 0): InventorySummary => ({ businessDate: '2026-12-14', skus, unidentified: { units: unidentified, exceptions: unidentified ? 1 : 0 } });

describe('stockTotals', () => {
  it('splits physical stock into parts that add up, and never counts unidentified goods as physical', () => {
    const totals = stockTotals(
      summary([sku({ physical: 100, available: 50, reserved: 20, fulfilmentCustody: 10, restricted: 5, byCondition: { PENDING_QC: 8, ACCEPTED: 87, QC_HOLD: 5, REJECTED: 0, DAMAGED: 0, RESTRICTED: 0 } }), sku({ physical: 10, available: 10 })], 3),
    );
    expect(totals).toMatchObject({ physical: 110, available: 60, reserved: 20, custody: 10, pendingQc: 8, restricted: 5, other: 7 });
  });

  it('refuses a split when states overlap instead of showing a wrong one', () => {
    expect(stockTotals(summary([sku({ physical: 10, fulfilmentCustody: 10, restricted: 10 })])).other).toBeNull();
  });
});
