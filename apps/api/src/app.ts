import { assignmentRouter } from './modules/auto-assignment/assignment.routes.js';
import { assignmentEngine } from './modules/auto-assignment/assignment.service.js';
import { planningRouter } from './modules/planning/planning.routes.js';
import { replenishmentConfirmHandlers } from './modules/replenishment/replenishment.execution.js';
import { replenishmentRouter } from './modules/replenishment/replenishment.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { adjustmentsRouter } from './modules/adjustments/adjustments.routes.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import { outboundRouter } from './modules/outbound/outbound.routes.js';
import { outboundConfirmHandlers } from './modules/outbound/outbound.confirm.js';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { DataSource } from 'typeorm';
import type { AppConfig } from './config.js';
import { logger } from './logger.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { inboundConfirmHandlers } from './modules/inbound/inbound.confirm.js';
import { inboundRouter } from './modules/inbound/inbound.routes.js';
import { inventoryRouter } from './modules/inventory/inventory.routes.js';
import { operationsRouter } from './modules/operations/operations.routes.js';
import { createCommandRunner } from './modules/operations/run-command.js';
import { tasksRouter } from './modules/tasks/tasks.routes.js';
import { warehouseRouter } from './modules/warehouse/warehouse.routes.js';
import { errorHandler, notFoundHandler } from './plugins/errors.js';
import { requireSameOrigin } from './plugins/origin-check.js';
import { noStore, requestId } from './plugins/request-context.js';
import { spaRouter } from './plugins/spa.js';
import { systemClock, type Clock } from './time.js';

export interface AppDependencies {
  config: AppConfig;
  dataSource: DataSource;
  /** Business time for commands and date-dependent reads (tests inject a fixed clock). */
  clock?: Clock;
}

/** Builds the Express application without binding a port (server.ts listens; tests use Supertest). */
export function createApp({ config, dataSource, clock = systemClock }: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  // Only the configured hosting proxy is trusted for X-Forwarded-* (default: none).
  app.set('trust proxy', config.trustProxy);

  const secure = config.session.secureCookie;
  app.use(requestId);
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: secure ? [] : null } },
      strictTransportSecurity: secure,
    }),
  );

  const auth = createAuthService(dataSource, config.session.ttlHours);
  const runner = createCommandRunner({ dataSource, clock, afterExecute: assignmentEngine.afterExecute });
  const cookieName = config.session.cookieName;
  const api = express.Router();
  api.use(noStore);
  api.use(requireSameOrigin(config.allowedOrigins));
  api.use(express.json({ limit: '100kb' }));
  api.use(cookieParser());
  api.use('/v1/health', healthRouter(dataSource));
  api.use('/v1/auth', authRouter(auth, config));
  api.use('/v1/warehouses', warehouseRouter(dataSource, auth, cookieName));
  api.use('/v1/warehouses/:warehouseId/operations', operationsRouter(dataSource, auth, cookieName));
  api.use('/v1/warehouses/:warehouseId', catalogRouter(dataSource, auth, cookieName, runner));
  api.use('/v1/warehouses/:warehouseId', inventoryRouter(dataSource, auth, cookieName, clock));
  api.use('/v1/warehouses/:warehouseId', inboundRouter(dataSource, auth, cookieName, runner, clock));
  api.use('/v1/warehouses/:warehouseId', assignmentRouter(dataSource, auth, cookieName, runner, clock));
  api.use('/v1/warehouses/:warehouseId', tasksRouter(dataSource, auth, cookieName, runner, { ...inboundConfirmHandlers, ...outboundConfirmHandlers, ...replenishmentConfirmHandlers }));
  api.use('/v1/warehouses/:warehouseId', outboundRouter(dataSource, auth, cookieName, runner));
  api.use('/v1/warehouses/:warehouseId', ordersRouter(dataSource, auth, cookieName, runner, clock));
  api.use('/v1/warehouses/:warehouseId', adjustmentsRouter(dataSource, auth, cookieName, runner));
  api.use('/v1/warehouses/:warehouseId', auditRouter(dataSource, auth, cookieName));
  api.use('/v1/warehouses/:warehouseId', planningRouter(dataSource, auth, cookieName, runner, clock));
  api.use('/v1/warehouses/:warehouseId', replenishmentRouter(dataSource, auth, cookieName, runner, clock));
  api.use(notFoundHandler);
  app.use('/api', api);

  if (config.webDistDir && existsSync(path.join(config.webDistDir, 'index.html'))) {
    app.use(spaRouter(config.webDistDir));
  } else if (config.env === 'production') {
    logger.warn('web build not found; serving the API only', { webDistDir: config.webDistDir });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
