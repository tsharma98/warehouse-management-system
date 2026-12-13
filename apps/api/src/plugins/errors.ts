import type { ErrorCode, ErrorEnvelope } from '@wms/contracts';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { describeError, logger } from '../logger.js';

export class AppError extends Error {
  override name = 'AppError';

  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const DATABASE_UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08004', // sqlserver_rejected_establishment_of_sqlconnection
  '08006', // connection_failure
  '53300', // too_many_connections
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
]);

export function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const candidates = [error, (error as { driverError?: unknown }).driverError];
  return candidates.some((candidate) => {
    if (!(candidate instanceof Error)) return false;
    const code = (candidate as { code?: unknown }).code;
    if (typeof code === 'string' && DATABASE_UNAVAILABLE_CODES.has(code)) return true;
    // pg pool/connection failures and TypeORM's "not connected" errors (pool closed on shutdown).
    return /timeout exceeded when trying to connect|Connection terminated|pool after calling end|Driver not Connected|connection is not yet established/i.test(
      candidate.message,
    );
  });
}

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) {
    return new AppError(
      400,
      'VALIDATION_FAILED',
      'Request validation failed.',
      error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
  }
  // body-parser errors carry a `type`; only these are client errors we can describe safely.
  const type = (error as { type?: unknown } | null)?.type;
  if (type === 'entity.too.large') return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  if (typeof type === 'string' && (type.startsWith('entity.') || type.endsWith('.unsupported'))) {
    return new AppError(400, 'VALIDATION_FAILED', 'Request body could not be parsed.');
  }
  if (isDatabaseUnavailable(error)) {
    return new AppError(503, 'SERVICE_UNAVAILABLE', 'Service temporarily unavailable. Retry later.');
  }
  return new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'Resource not found.'));
};

/** Single exit for errors: the uniform envelope, never stack traces, SQL or driver messages. */
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  const appError = toAppError(error);
  if (appError.status >= 500) {
    logger.error('request failed', { requestId: req.requestId, method: req.method, path: req.path, ...describeError(error) });
  }
  if (res.headersSent) {
    next(error);
    return;
  }
  const body: ErrorEnvelope = {
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details === undefined ? {} : { details: appError.details }),
    },
    requestId: req.requestId,
  };
  res.status(appError.status).json(body);
};
