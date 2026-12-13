import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError } from './errors.js';

/**
 * Limits failed sign-in attempts per client IP (successful logins are not counted).
 * In-memory store: correct for the single API instance this project deploys; a
 * multi-instance deployment would need a shared store. Client IP depends on TRUST_PROXY.
 */
export function loginRateLimit(options: { max: number; windowMs: number }): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.max,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many failed sign-in attempts. Try again later.'));
    },
  });
}
