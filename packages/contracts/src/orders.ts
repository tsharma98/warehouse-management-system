import { z } from 'zod';
import { pageQuerySchema, pageSchema } from './catalog.js';
export const orderLifecycleSchema = z.enum(['OPEN', 'RESERVED', 'RELEASED', 'CANCELLING', 'CANCELLED', 'DISPATCHED']);
export const orderLineInputSchema = z.strictObject({ skuId: z.uuid(), quantity: z.int().min(1).max(2147483647) });
export const orderLinesInputSchema = z.array(orderLineInputSchema).min(1).max(100);
export const createOrderSchema = z.strictObject({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/), lines: orderLinesInputSchema });
export const editOrderSchema = z.strictObject({ expectedVersion: z.int().positive(), lines: orderLinesInputSchema });
export const orderActionSchema = z.strictObject({ expectedVersion: z.int().positive() });
export const orderSchema = z.object({
    id: z.uuid(), code: z.string(), lifecycle: orderLifecycleSchema,
    demandDate: z.iso.date(), version: z.number(), holdReason: z.string().nullable(),
    lines: z.array(z.object({ id: z.uuid(), skuId: z.uuid(), skuCode: z.string(), quantity: z.number(), storage: z.number(), custody: z.number(), deficit: z.number(), dispatched: z.number(), invalidBacking: z.number() })),
    commitments: z.array(z.object({ id: z.uuid(), orderLineId: z.uuid(), sourceBalanceId: z.uuid(), lotId: z.uuid(), replacesCommitmentId: z.uuid().nullable(), q: z.number(), s: z.number(), f: z.number(), d: z.number(), h: z.number(), r: z.number() })),
});
// Query strings must be scalar decimal integers, not empty strings, arrays or exponent notation.
const pageInteger = (value: unknown) => value === undefined || typeof value === 'number'
    ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
export const orderListQuerySchema = pageQuerySchema.extend({
    limit: z.preprocess(pageInteger, pageQuerySchema.shape.limit),
    offset: z.preprocess(pageInteger, pageQuerySchema.shape.offset),
    lifecycle: orderLifecycleSchema.optional(),
    /** A recorded hold reason; does not trigger eligibility revalidation or create a new lifecycle. */
    held: z.enum(['true', 'false']).transform(value => value === 'true').optional(),
    q: z.string().trim().max(64).optional(),
}).strict();
export const orderListSchema = z.object({ items: z.array(orderSchema), page: pageSchema });
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
export type OrderList = z.infer<typeof orderListSchema>;
export type Order = z.infer<typeof orderSchema>;
export type CreateOrder = z.infer<typeof createOrderSchema>;
export type EditOrder = z.infer<typeof editOrderSchema>;
