import { it, expect } from 'vitest';
import { planningQuerySchema, updatePlanningSettingsSchema, syntheticHistorySchema } from '../src/index.js';
it('defaults completed-day planning and rejects invalid windows and imprecise uplift', () => {
    expect(planningQuerySchema.parse({})).toEqual({ historySource: 'REAL' });
    for (const q of [{ lookbackDays: 0 }, { horizonDays: 366 }, { upliftPct: 'NaN' }, { upliftPct: '-1' }, { upliftPct: '1.23456' }])
        expect(planningQuerySchema.safeParse(q).success).toBe(false);
});
it('rejects zero productivity and missing version', () => { expect(updatePlanningSettingsSchema.safeParse({ receivingRate: '0' }).success).toBe(false); });
it('rejects impossible history dates and negative demand', () => { expect(syntheticHistorySchema.safeParse({ coverageStart: '2026-02-30', coverageEnd: '2026-03-01', rows: [] }).success).toBe(false); expect(syntheticHistorySchema.safeParse({ coverageStart: '2026-03-01', coverageEnd: '2026-03-01', rows: [{ date: '2026-03-01', skuId: '9a49e8b5-a01a-4870-a2df-4877fd8727d6', orderKey: 'A', units: -1 }] }).success).toBe(false); });
