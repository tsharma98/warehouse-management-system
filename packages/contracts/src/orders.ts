import { z } from 'zod';
export const orderLineInputSchema = z.strictObject({ skuId: z.uuid(), quantity: z.int().min(1).max(2147483647) });
export const orderLinesInputSchema = z.array(orderLineInputSchema).min(1).max(100);
export const createOrderSchema = z.strictObject({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/), lines: orderLinesInputSchema });
export const editOrderSchema = z.strictObject({ expectedVersion: z.int().positive(), lines: orderLinesInputSchema });
export const orderActionSchema = z.strictObject({ expectedVersion: z.int().positive() });
export const orderSchema = z.object({
    id: z.uuid(), code: z.string(), lifecycle: z.enum(['OPEN', 'RESERVED', 'RELEASED', 'CANCELLING', 'CANCELLED', 'DISPATCHED']),
    demandDate: z.iso.date(), version: z.number(), holdReason: z.string().nullable(),
    lines: z.array(z.object({ id: z.uuid(), skuId: z.uuid(), skuCode: z.string(), quantity: z.number(), storage: z.number(), custody: z.number(), deficit: z.number(), dispatched: z.number(), invalidBacking: z.number() })),
    commitments: z.array(z.object({ id: z.uuid(), orderLineId: z.uuid(), sourceBalanceId: z.uuid(), lotId: z.uuid(), replacesCommitmentId: z.uuid().nullable(), q: z.number(), s: z.number(), f: z.number(), d: z.number(), h: z.number(), r: z.number() })),
});
export const orderListSchema = z.object({ items: z.array(orderSchema) });
export type Order = z.infer<typeof orderSchema>;
export type CreateOrder = z.infer<typeof createOrderSchema>;
export type EditOrder = z.infer<typeof editOrderSchema>;
