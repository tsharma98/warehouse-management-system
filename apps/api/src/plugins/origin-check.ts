import type { RequestHandler } from 'express';
import { AppError } from './errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Same-origin CSRF protection for state-changing requests: the Origin header must exactly
 * match a configured application origin. Browsers always send Origin on POST/PUT/PATCH/DELETE,
 * so a missing header is rejected too. Non-browser clients (tests, scripts) must send the
 * application origin explicitly. No CORS headers are ever emitted.
 */
export function requireSameOrigin(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.get('origin');
    if (origin !== undefined && allowed.has(origin)) {
      next();
      return;
    }
    next(new AppError(403, 'ORIGIN_REJECTED', 'Request origin is not allowed.'));
  };
}
