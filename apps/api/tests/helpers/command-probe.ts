import { roleSchema, uuidSchema } from '@wms/contracts';
import cookieParser from 'cookie-parser';
import express, { Router, type Express } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { readIdempotencyKey } from '../../src/modules/operations/idempotency-key.js';
import type { CommandContext, CommandDefinition, CommandRunner } from '../../src/modules/operations/run-command.js';
import { authenticate, requireWarehouseRole } from '../../src/plugins/authenticate.js';
import { AppError, errorHandler } from '../../src/plugins/errors.js';
import { requireSameOrigin } from '../../src/plugins/origin-check.js';
import { requestId } from '../../src/plugins/request-context.js';
import { COOKIE_NAME, ORIGIN, testConfig } from './app.js';

/**
 * TEST-ONLY business commands for the command kernel (FOUNDATION-002). They mutate counters in a
 * disposable `kernel_probe` schema that tests create and drop, and are mounted only on the app
 * built here: no production route, table or migration contains them.
 */

export async function installProbeSchema(owner: DataSource): Promise<void> {
  await dropProbeSchema(owner);
  await owner.query('CREATE SCHEMA kernel_probe');
  await owner.query(`CREATE TABLE kernel_probe.counters (
    id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    warehouse_id uuid NOT NULL,
    name text NOT NULL,
    value integer NOT NULL DEFAULT 0 CHECK (value >= 0),
    held boolean NOT NULL DEFAULT false,
    assignee_user_id uuid,
    PRIMARY KEY (warehouse_id, name)
  )`);
  await owner.query('GRANT USAGE ON SCHEMA kernel_probe TO wms_runtime');
  await owner.query('GRANT SELECT, INSERT, UPDATE ON kernel_probe.counters TO wms_runtime');
}

export async function dropProbeSchema(owner: DataSource): Promise<void> {
  await owner.query('DROP SCHEMA IF EXISTS kernel_probe CASCADE');
}

export interface ProbeExecution {
  command: string;
  operationId: string;
  businessDate: string;
  lockTimeout: string;
  isolation: string;
}

/** Lets a test observe executions and inject a failure after a command has written. */
export interface ProbeHooks {
  executions: ProbeExecution[];
  failAfterWrite?: 'error' | 'rejected' | undefined;
  /** Runs in `decrement` while it holds the warehouse lock and before it locks the probe row. */
  beforeRowLock?: (() => Promise<void>) | undefined;
  /** SQLSTATEs of failed probe row locks, because a deadlock and a lock timeout give the same 503. */
  rowLockErrors?: unknown[];
}

interface ProbeRow {
  id: string;
  value: number;
  held: boolean;
  assignee_user_id: string | null;
}

export interface ProbeResult {
  value: number;
  held: boolean;
}

export const countSchema = z.strictObject({
  by: z.int().min(1).max(1000),
  max: z.int().min(0).max(1_000_000).optional(),
  note: z.string().trim().min(1).max(100).optional(),
});
type CountPayload = z.infer<typeof countSchema>;

export const assignSchema = z.strictObject({ assigneeUserId: uuidSchema.nullable() });
type AssignPayload = z.infer<typeof assignSchema>;

async function observe(ctx: CommandContext, hooks: ProbeHooks, command: string): Promise<void> {
  const [settings] = await ctx.manager.query<{ lock_timeout: string; isolation: string }[]>(
    `SELECT current_setting('lock_timeout') AS lock_timeout, current_setting('transaction_isolation') AS isolation`,
  );
  hooks.executions.push({
    command,
    operationId: ctx.operationId,
    businessDate: ctx.businessDate,
    lockTimeout: settings?.lock_timeout ?? '',
    isolation: settings?.isolation ?? '',
  });
}

/** Creates the probe if needed and reads it WITHOUT a row lock: only the warehouse lock protects the update. */
async function readProbe(ctx: CommandContext): Promise<ProbeRow> {
  await ctx.manager.query(
    `INSERT INTO kernel_probe.counters (warehouse_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [ctx.warehouse.id, ctx.target],
  );
  const [row] = await ctx.manager.query<ProbeRow[]>(
    `SELECT id, value, held, assignee_user_id FROM kernel_probe.counters WHERE warehouse_id = $1 AND name = $2`,
    [ctx.warehouse.id, ctx.target],
  );
  if (!row) throw new Error('probe row missing');
  return row;
}

function injectFailure(hooks: ProbeHooks): void {
  if (hooks.failAfterWrite === 'error') throw new Error('injected failure after the command wrote');
  if (hooks.failAfterWrite === 'rejected') {
    throw new AppError(403, 'FORBIDDEN', 'Injected business rejection after the command wrote.');
  }
}

export function probeCommands(hooks: ProbeHooks) {
  /** Adds `by`; holds instead (a committed business hold) if that would exceed `max`. Respects assignment. */
  const increment: CommandDefinition<CountPayload, ProbeResult> = {
    name: 'probe.increment',
    roles: ['MANAGER', 'WORKER'],
    reason: (payload) => payload.note,
    async execute(ctx, { by, max }) {
      await observe(ctx, hooks, 'probe.increment');
      const probe = await readProbe(ctx);
      if (probe.assignee_user_id !== null && probe.assignee_user_id !== ctx.actor.userId) {
        throw new AppError(403, 'FORBIDDEN', 'This probe is assigned to someone else.');
      }
      if (max !== undefined && probe.value + by > max) {
        await ctx.manager.query('UPDATE kernel_probe.counters SET held = true WHERE id = $1', [probe.id]);
        await ctx.audit({ entityType: 'probe', entityId: probe.id, action: 'held', before: { held: probe.held }, after: { held: true } });
        return { outcome: 'HELD', result: { value: probe.value, held: true } };
      }
      const value = probe.value + by;
      await ctx.manager.query('UPDATE kernel_probe.counters SET value = $2, held = false WHERE id = $1', [probe.id, value]);
      await ctx.audit({ entityType: 'probe', entityId: probe.id, action: 'incremented', before: { value: probe.value }, after: { value } });
      injectFailure(hooks);
      return { outcome: 'APPLIED', result: { value, held: false } };
    },
  };

  /** Subtracts `by` after locking the probe row (warehouse → probe order); the CHECK value >= 0 can fail midway. */
  const decrement: CommandDefinition<CountPayload, ProbeResult> = {
    name: 'probe.decrement',
    roles: ['MANAGER', 'WORKER'],
    async execute(ctx, { by }) {
      await observe(ctx, hooks, 'probe.decrement');
      await hooks.beforeRowLock?.();
      const [probe] = await ctx.manager
        .query<ProbeRow[]>(
          `SELECT id, value, held, assignee_user_id FROM kernel_probe.counters
            WHERE warehouse_id = $1 AND name = $2 FOR UPDATE`,
          [ctx.warehouse.id, ctx.target],
        )
        .catch((error: unknown) => {
          hooks.rowLockErrors?.push((error as { code?: unknown }).code);
          throw error;
        });
      if (!probe) throw new AppError(404, 'NOT_FOUND', 'Probe not found.');
      // Audit first, so a failing UPDATE proves this earlier write rolls back too.
      await ctx.audit({ entityType: 'probe', entityId: probe.id, action: 'decremented', before: { value: probe.value }, after: { value: probe.value - by } });
      await ctx.manager.query('UPDATE kernel_probe.counters SET value = value - $2 WHERE id = $1', [probe.id, by]);
      return { outcome: 'APPLIED', result: { value: probe.value - by, held: probe.held } };
    },
  };

  /** Manager-only: assigns the probe, so later increments by anyone else are refused. */
  const assign: CommandDefinition<AssignPayload, AssignPayload> = {
    name: 'probe.assign',
    roles: ['MANAGER'],
    async execute(ctx, { assigneeUserId }) {
      await observe(ctx, hooks, 'probe.assign');
      const probe = await readProbe(ctx);
      await ctx.manager.query('UPDATE kernel_probe.counters SET assignee_user_id = $2 WHERE id = $1', [probe.id, assigneeUserId]);
      await ctx.audit({
        entityType: 'probe',
        entityId: probe.id,
        action: 'assigned',
        before: { assigneeUserId: probe.assignee_user_id },
        after: { assigneeUserId },
      });
      return { outcome: 'APPLIED', result: { assigneeUserId } };
    },
  };

  return { increment, decrement, assign };
}

/**
 * The production app plus `POST /api/v1/warehouses/:warehouseId/probes/:name/{increment,decrement,assign}`,
 * wired like a real command route: same-origin check, authentication, a membership pre-check of
 * any role (the kernel enforces the command's roles under the lock), schema validation, the
 * Idempotency-Key, then the kernel.
 */
export function buildProbeApp(runtime: DataSource, runner: CommandRunner, hooks: ProbeHooks): Express {
  const auth = createAuthService(runtime, 1);
  const commands = probeCommands(hooks);
  const probes = Router({ mergeParams: true });
  probes.use(authenticate(auth, COOKIE_NAME), requireWarehouseRole(auth, roleSchema.options));

  function mount<P, R>(verb: string, command: CommandDefinition<P, R>, schema: z.ZodType<P>): void {
    probes.post(`/:name/${verb}`, async (req, res) => {
      const payload = schema.parse(req.body);
      const response = await runner.run(command, {
        warehouseId: req.warehouseAccess!.warehouseId,
        actor: { userId: req.auth!.userId, sessionId: req.auth!.sessionId },
        idempotencyKey: readIdempotencyKey(req),
        target: req.params.name ?? '',
        payload,
      });
      res.status(response.status).json(response.body);
    });
  }
  mount('increment', commands.increment, countSchema);
  mount('decrement', commands.decrement, countSchema);
  mount('assign', commands.assign, assignSchema);

  const app = express();
  app.use(requestId);
  app.use('/api/v1/warehouses/:warehouseId/probes', requireSameOrigin([ORIGIN]), express.json(), cookieParser(), probes);
  app.use(createApp({ config: testConfig(), dataSource: runtime }));
  app.use(errorHandler);
  return app;
}
