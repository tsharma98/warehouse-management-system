import { z } from 'zod';

/** Request header that carries the client's operation identity on every business command (D-024). */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/**
 * Outcome of a committed command. APPLIED: its effects were committed. HELD: a committed business
 * hold (for example a reservation that could not be backed); also HTTP 200, stored and replayed like
 * any result. A new attempt after a hold needs a new key. Failures are not outcomes: they roll back
 * and record nothing.
 */
export const operationOutcomeSchema = z.enum(['APPLIED', 'HELD']);
export type OperationOutcome = z.infer<typeof operationOutcomeSchema>;

/**
 * Response of every business command and of `GET /warehouses/:warehouseId/operations/:key`.
 * `replayed` is true when the stored result of an earlier execution is returned instead of
 * executing again. Commands narrow `result` with their own schema.
 */
export const commandResponseSchema = z.object({
  operationId: z.uuid(),
  idempotencyKey: z.uuid(),
  command: z.string(),
  target: z.string(),
  outcome: operationOutcomeSchema,
  reason: z.string().nullable(),
  recordedAt: z.iso.datetime(),
  replayed: z.boolean(),
  result: z.unknown(),
});
export type CommandResponse = z.infer<typeof commandResponseSchema>;
