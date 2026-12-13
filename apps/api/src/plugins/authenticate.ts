import type { Role } from '@wms/contracts';
import { uuidSchema } from '@wms/contracts';
import type { RequestHandler } from 'express';
import type { AuthService } from '../modules/auth/auth.service.js';
import { isWellFormedSessionToken } from '../modules/auth/session-token.js';
import { AppError } from './errors.js';

/** Reads the session cookie and rejects the request with 401 unless it maps to a live session. */
export function authenticate(auth: AuthService, cookieName: string): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = (req.cookies as Record<string, unknown> | undefined)?.[cookieName];
    const user = isWellFormedSessionToken(token) ? await auth.resolveSession(token) : null;
    if (!user) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required.'));
      return;
    }
    req.auth = user;
    next();
  };
}

/**
 * Warehouse-scoped authorization for `/:warehouseId` routes. Membership and role are read
 * from the database on every request, so deactivation and role changes take effect at once.
 */
export function requireWarehouseRole(auth: AuthService, allowedRoles: readonly Role[]): RequestHandler {
  return async (req, _res, next) => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required.'));
      return;
    }
    const warehouseId = uuidSchema.safeParse(req.params.warehouseId);
    if (!warehouseId.success) {
      next(new AppError(400, 'VALIDATION_FAILED', 'Invalid warehouse id.'));
      return;
    }
    const role = await auth.findActiveRole(req.auth.userId, warehouseId.data);
    if (role === null || !allowedRoles.includes(role)) {
      next(new AppError(403, 'FORBIDDEN', 'You do not have access to this resource.'));
      return;
    }
    req.warehouseAccess = { warehouseId: warehouseId.data, role };
    next();
  };
}
