import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

/** Assigns a server-generated request id, echoed in X-Request-Id and every error envelope. */
export const requestId: RequestHandler = (req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
};

/** API responses are user-specific; never let browsers or proxies cache them. */
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};
