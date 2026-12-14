import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';
import { AppError } from '../../plugins/errors.js';
import { readIdempotencyKey } from './idempotency-key.js';
import type { CommandDefinition, CommandRunner } from './run-command.js';

/**
 * An Express handler for one business command, wired as D-033 requires: the route has already
 * authenticated the caller and checked an active membership of any role (so historical replay
 * works after a role change); here the body is schema-validated and the Idempotency-Key read, and
 * the kernel then enforces the command's roles, state and references under the warehouse lock.
 */
export function commandHandler<P, R>(
  runner: CommandRunner,
  command: CommandDefinition<P, R>,
  schema: z.ZodType<P>,
  target: (req: Request) => string,
): RequestHandler {
  return async (req, res) => {
    if (!req.auth || !req.warehouseAccess) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.');
    const payload = schema.parse(req.body);
    const response = await runner.run(command, {
      warehouseId: req.warehouseAccess.warehouseId,
      actor: { userId: req.auth.userId, sessionId: req.auth.sessionId },
      idempotencyKey: readIdempotencyKey(req),
      target: target(req),
      payload,
    });
    res.status(response.status).json(response.body);
  };
}

/** A UUID route parameter, or 404 (an unparseable id cannot name an existing entity). */
export function uuidParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
  }
  return value.toLowerCase();
}
