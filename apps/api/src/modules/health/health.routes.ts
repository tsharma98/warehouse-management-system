import type { HealthResponse } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { describeError, logger } from '../../logger.js';
import { AppError } from '../../plugins/errors.js';

const HEALTH_QUERY_TIMEOUT_MS = 3_000;

/** Liveness plus database reachability. Failures are logged server-side, never described to clients. */
export function healthRouter(dataSource: DataSource): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    try {
      await withTimeout(dataSource.query('SELECT 1'), HEALTH_QUERY_TIMEOUT_MS);
    } catch (error) {
      logger.warn('health check failed', { requestId: req.requestId, ...describeError(error) });
      throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Service temporarily unavailable. Retry later.');
    }
    const body: HealthResponse = { status: 'ok' };
    res.json(body);
  });
  return router;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Health query exceeded ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
