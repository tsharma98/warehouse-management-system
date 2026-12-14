import { z } from 'zod';
import { pageQuerySchema, pageSchema } from './catalog.js';
import { operationOutcomeSchema } from './operations.js';

/** One recorded change (INV-14): who did what to which record, through which command, and why. */
export const auditEventSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  entityType: z.string(),
  entityId: z.uuid(),
  action: z.string(),
  before: z.unknown(),
  after: z.unknown(),
  operationId: z.uuid(),
  command: z.string(),
  outcome: operationOutcomeSchema,
  reason: z.string().nullable(),
  actor: z.object({ userId: z.uuid(), displayName: z.string() }),
});
export type AuditEvent = z.infer<typeof auditEventSchema>;

export const auditListQuerySchema = pageQuerySchema.extend({
  entityType: z.string().trim().min(1).max(40).optional(),
  entityId: z.uuid().optional(),
});
export type AuditListQuery = z.infer<typeof auditListQuerySchema>;
export const auditListSchema = z.object({ items: z.array(auditEventSchema), page: pageSchema });
