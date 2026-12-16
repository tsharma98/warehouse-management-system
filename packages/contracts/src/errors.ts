import { z } from 'zod';

/** Error codes emitted by the API. Later slices extend this list with their own codes. */
export const errorCodeSchema = z.enum([
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'FORBIDDEN',
  'ORIGIN_REJECTED',
  'NOT_FOUND',
  'IDEMPOTENCY_CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  // INV-CORE (all 409): stale edits, uniqueness, state that forbids the change, and the placement,
  // stock, tracking and scan rules of ARCHITECTURE §2–3.
  'STALE_VERSION',
  'ALREADY_EXISTS',
  'IN_USE',
  'LOCATION_UNAVAILABLE',
  'INCOMPATIBLE_LOCATION',
  'MIXED_SKU',
  'CAPACITY_EXCEEDED',
  'WEIGHT_EXCEEDED',
  'WEIGHT_UNKNOWN',
  'INSUFFICIENT_STOCK',
  'INELIGIBLE_STOCK',
  'TRACKING_CONFLICT',
  'IDENTITY_MISMATCH',
  'INVALID_TRANSITION',
  // INBOUND (409): a confirmation larger than the task's remaining quantity (receipt excess is
  // reported as unexpected goods instead, FR-002).
  'QUANTITY_EXCEEDS_REMAINING',
  // WF-03 (409): the member lacks a configured skill, zone permission or equipment authorization.
  'NOT_QUALIFIED',
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** Uniform error envelope: `{ error: { code, message, details? }, requestId }` (ARCHITECTURE §4). */
export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
  }),
  requestId: z.string(),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
