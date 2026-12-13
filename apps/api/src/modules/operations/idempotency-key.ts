import { IDEMPOTENCY_KEY_HEADER, uuidSchema } from '@wms/contracts';
import type { Request } from 'express';
import { AppError } from '../../plugins/errors.js';

/** The UUID `Idempotency-Key` every business command requires (D-024); 400 if missing or malformed. */
export function readIdempotencyKey(req: Request): string {
  const parsed = uuidSchema.safeParse(req.get(IDEMPOTENCY_KEY_HEADER));
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_FAILED', 'A UUID Idempotency-Key header is required.', [
      { path: IDEMPOTENCY_KEY_HEADER, message: 'Expected a UUID.' },
    ]);
  }
  return parsed.data.toLowerCase();
}
