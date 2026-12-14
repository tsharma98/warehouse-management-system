import { z } from 'zod';
import { isoDateSchema, uuidSchema } from './common.js';
const decimal = z.string().regex(/^\d{1,14}(\.\d{1,4})?$/);
const positiveDecimal = decimal.refine(v => /[1-9]/.test(v), 'Must be positive.');
export const planningSettingsSchema = z.object({
    version: z.number().int().positive(),
    lookbackDays: z.number().int().min(1).max(365), horizonDays: z.number().int().min(1).max(365),
    upliftPct: decimal, nearExpiryDays: z.number().int().min(1).max(365),
    historyStartDate: isoDateSchema.nullable(),
    productiveHoursPerDay: positiveDecimal.nullable(), availableWorkers: z.number().int().min(0).max(1000000).nullable(),
    receivingRate: positiveDecimal.nullable(), putawayRate: positiveDecimal.nullable(),
    pickingRate: positiveDecimal.nullable(), packingRate: positiveDecimal.nullable(), hourlyLabourCost: decimal.nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/),
});
export const updatePlanningSettingsSchema = planningSettingsSchema.omit({ version: true }).extend({ expectedVersion: z.number().int().positive() }).strict();
export const planningQuerySchema = z.object({
    historySource: z.enum(['REAL', 'SYNTHETIC']).default('REAL'),
    lookbackDays: z.coerce.number().int().min(1).max(365).optional(),
    horizonDays: z.coerce.number().int().min(1).max(365).optional(),
    upliftPct: decimal.optional(),
});
export const syntheticHistorySchema = z.object({
    coverageStart: isoDateSchema, coverageEnd: isoDateSchema,
    rows: z.array(z.object({ date: isoDateSchema, skuId: uuidSchema, orderKey: z.string().min(1).max(80), units: z.number().int().positive().max(2147483647) }).strict()).max(1000),
}).strict();
const integer = z.string().regex(/^\d+$/);
const amount = z.object({ exact: z.string(), display: z.string(), unknownUnits: integer });
export const planningReportSchema = z.object({
    calculatedAt: z.string(), businessDate: isoDateSchema, horizonEnd: isoDateSchema,
    settings: planningSettingsSchema,
    history: z.object({ source: z.enum(['REAL', 'SYNTHETIC']), start: isoDateSchema, end: isoDateSchema, coverageStartDate: isoDateSchema.nullable(), coverageEndDate: isoDateSchema.nullable(), coveredDays: z.number().int(), requestedDays: z.number().int(), confidence: z.enum(['AVAILABLE', 'LOW', 'UNAVAILABLE']), units: integer, distinctOrders: integer }),
    forecast: z.array(z.object({ skuId: uuidSchema, skuCode: z.string(), historicalUnits: integer, forecastUnits: integer.nullable(), available: integer, unbackedBacklog: integer, invalidBacking: integer, shortage: integer.nullable(), nearExpiry: integer, expired: integer, deficit: integer })),
    workforce: z.object({
        planningDays: z.number().int(), forecastOrders: integer.nullable(), existingOrders: integer,
        operations: z.array(z.object({ operation: z.enum(['receiving', 'putaway', 'picking', 'packing']), knownWorkload: integer, forecastWorkload: integer.nullable(), rate: z.string().nullable(), hours: z.string().nullable(), exactHours: z.object({ numerator: integer, denominator: integer }).nullable() })),
        knownHours: z.string(), totalHours: z.string().nullable(), requiredWorkers: integer.nullable(), availableWorkers: integer.nullable(), gap: integer.nullable(), labourCost: z.object({ exact: z.string(), display: z.string() }).nullable(), limitations: z.array(z.string()),
    }),
    financials: z.object({ currency: z.string(), physical: amount, available: amount, damaged: amount, nearExpiry: amount, loss: amount, unidentifiedUnits: integer,
        losses: z.array(z.object({ movementId: uuidSchema, operationId: uuidSchema, skuId: uuidSchema, quantity: integer, unitCostSnapshot: z.string().nullable(), occurredAt: z.string() })),
    }),
    locations: z.array(z.object({ locationId: uuidSchema, code: z.string(), physicalUnits: integer, pendingUnits: integer, unidentifiedUnits: integer, effectiveUnits: integer, effectiveGrams: integer.nullable(), unitCapacity: integer.nullable(), maxWeightGrams: integer.nullable(), unitUtilizationPct: z.string().nullable(), weightUtilizationPct: z.string().nullable() })),
    recommendations: z.array(z.object({ id: z.string(), rule: z.string(), severity: z.enum(['INFO', 'WARNING', 'CRITICAL']), entityId: uuidSchema, evidence: z.string(), recommendation: z.string(), actionHref: z.string() })),
});
export type PlanningSettings = z.infer<typeof planningSettingsSchema>;
export type PlanningReport = z.infer<typeof planningReportSchema>;
export type PlanningQuery = z.infer<typeof planningQuerySchema>;
