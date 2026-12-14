import { z } from 'zod';
import { positiveQuantitySchema } from './catalog.js';
import { reasonSchema, scanSchema } from './tasks.js';
export const releaseOrderSchema = z.strictObject({ expectedVersion: z.int().positive(), packingLocationId: z.uuid(), assigneeUserId: z.uuid().nullable() });
export const outboundTaskSchema = z.strictObject({ type: z.enum(['PACK', 'STAGE', 'DISPATCH']), destinationLocationId: z.uuid().nullable(), assigneeUserId: z.uuid().nullable() });
export const recoveryTaskSchema = z.strictObject({ balanceId: z.uuid(), quantity: positiveQuantitySchema, destinationLocationId: z.uuid(), condition: z.enum(['ACCEPTED', 'RESTRICTED', 'DAMAGED', 'REJECTED']), purpose: z.enum(['CANCEL', 'REPLACE', 'REPACK']), assigneeUserId: z.uuid().nullable(), reason: reasonSchema });
export const shortResolutionSchema = z.strictObject({ taskId: z.uuid(), sourceLocationScan: scanSchema, skuScan: scanSchema, batchScan: scanSchema.nullable(), observedQuantity: z.int().nonnegative(), reason: reasonSchema });
export const cancelOrderSchema = z.strictObject({ expectedVersion: z.int().positive(), reason: reasonSchema });
export const departureSchema = z.strictObject({ complete: z.boolean(), packageScan: scanSchema, locationScan: scanSchema, reason: reasonSchema, contents: z.array(z.strictObject({ balanceId: z.uuid(), quantity: positiveQuantitySchema, skuScan: scanSchema, batchScan: scanSchema.nullable() })).min(1).max(1000) });
export const outboundDetailSchema = z.object({
    orderId: z.uuid(), packingLocationId: z.uuid().nullable(),
    package: z.object({ id: z.uuid(), code: z.string(), status: z.enum(['REPACK_REQUIRED', 'PACKED', 'STAGED', 'DISPATCHED', 'VOID']), packSeq: z.int(), stagingLocationId: z.uuid().nullable(), shipmentRef: z.string().nullable() }).nullable(),
    custody: z.array(z.object({ balanceId: z.uuid(), commitmentId: z.uuid(), lotId: z.uuid(), skuCode: z.string(), batchCode: z.string().nullable(), expiryDate: z.string().nullable(), locationId: z.uuid(), locationCode: z.string(), condition: z.string(), quantity: z.int() })),
    tasks: z.array(z.object({ id: z.uuid(), type: z.string(), status: z.string(), remaining: z.int() })),
    exceptions: z.array(z.object({ id: z.uuid(), type: z.string(), observed: z.record(z.string(), z.unknown()).nullable() })),
});
export const reconcileTaskSchema = z.strictObject({ taskId: z.uuid(), noMovement: z.literal(true), sourceLocationScan: scanSchema.nullable(), skuScan: scanSchema.nullable(), batchScan: scanSchema.nullable(), observedQuantity: z.int().nonnegative().nullable(), packageScan: scanSchema.nullable(), contents: z.array(departureSchema.shape.contents.element).max(1000).optional(), reason: reasonSchema });
export const taskPackageSchema = z.object({ packageCode: z.string(), custody: outboundDetailSchema.shape.custody });
export const acknowledgeStopSchema = z.strictObject({ noMovement: z.literal(true), note: reasonSchema });
