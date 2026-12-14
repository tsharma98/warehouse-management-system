import { randomUUID } from 'node:crypto';
import {
  EMPTY_SPATIAL,
  commandResponseSchema,
  locationSchema,
  skuSchema,
  zoneSchema,
  type CommandResponse,
  type CreateLocationRequest,
  type CreateSkuRequest,
  type Location,
  type Role,
  type Sku,
  type StockCondition,
  type TaskStatus,
  type TaskType,
  type Zone,
} from '@wms/contracts';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import type { DataSource } from 'typeorm';
import { hashSessionToken } from '../../src/modules/auth/session-token.js';
import { addStock, createReceiptLayer } from '../../src/modules/inventory/ledger.js';
import type { CommandContext, CommandResponse as KernelResponse, CommandRunner } from '../../src/modules/operations/run-command.js';
import type { Clock } from '../../src/time.js';
import { cookieHeader, login, ORIGIN, sessionToken } from './app.js';

/**
 * INV-CORE test helpers, reusable by later slices:
 * - `FixedClock`: a movable business clock injected into the app and the kernel.
 * - `signInActor`: a real session (cookie token plus the session id the kernel revalidates).
 * - `runTestCommand`: runs a TEST-ONLY handler through the real command kernel (warehouse lock,
 *   actor revalidation, clock, audit, operation record, rollback), to exercise inventory primitives
 *   before the workflow commands that will call them exist. Never mounted in the production app.
 * - `catalogApi`: master data through the real HTTP commands.
 * - `placeStock`: TEST-ONLY fixture that receives a layer straight into a location through the
 *   ledger primitives. It bypasses inbound receipt/QC/putaway on purpose (so RESERVE-ADJUST can
 *   build fixtures before INBOUND lands); production stock enters only through workflow commands.
 */

export class FixedClock implements Clock {
  constructor(private instant: Date) {}
  now(): Date {
    return new Date(this.instant);
  }
  set(iso: string): void {
    this.instant = new Date(iso);
  }
}

export interface Actor {
  userId: string;
  sessionId: string;
  token: string;
}

export async function signInActor(app: Express, runtime: DataSource, username: string, password: string): Promise<Actor> {
  const token = sessionToken(await login(app, username, password));
  const [row] = await runtime.query<{ id: string; user_id: string }[]>(
    `SELECT id, user_id FROM wms.user_sessions WHERE token_hash = $1`,
    [hashSessionToken(token)],
  );
  if (!row) throw new Error(`no session for ${username}`);
  return { userId: row.user_id, sessionId: row.id, token };
}

export interface TestCommandOptions {
  name?: string;
  roles?: readonly Role[];
  key?: string;
  target?: string;
  payload?: object;
}

/** Runs `execute` as a committed (or rolled back) command through the real kernel. */
export function runTestCommand<R>(
  runner: CommandRunner,
  warehouseId: string,
  actor: Actor,
  execute: (ctx: CommandContext) => Promise<R>,
  options: TestCommandOptions = {},
): Promise<KernelResponse> {
  return runner.run(
    {
      name: options.name ?? 'test.inventory',
      roles: options.roles ?? ['MANAGER', 'WORKER'],
      async execute(ctx) {
        return { outcome: 'APPLIED', result: (await execute(ctx)) ?? null };
      },
    },
    {
      warehouseId,
      actor: { userId: actor.userId, sessionId: actor.sessionId },
      idempotencyKey: options.key ?? randomUUID(),
      target: options.target ?? 'test',
      payload: options.payload ?? {},
    },
  );
}

export interface PlaceStockInput {
  skuId: string;
  locationId: string;
  quantity: number;
  batchCode?: string | null;
  expiryDate?: string | null;
  condition?: StockCondition;
  receivedAt?: Date;
}

export interface PlacedStock {
  lotId: string;
  balanceId: string;
}

/** TEST-ONLY: one new receipt layer received straight into `locationId` (default ACCEPTED). */
export async function placeStock(runner: CommandRunner, warehouseId: string, actor: Actor, input: PlaceStockInput): Promise<PlacedStock> {
  const response = await runTestCommand(
    runner,
    warehouseId,
    actor,
    async (ctx) => {
      const lot = await createReceiptLayer(ctx, {
        skuId: input.skuId,
        batchCode: input.batchCode ?? null,
        expiryDate: input.expiryDate ?? null,
        ...(input.receivedAt ? { receivedAt: input.receivedAt } : {}),
      });
      const { balance } = await addStock(ctx, {
        type: 'RECEIPT',
        to: { locationId: input.locationId, lotId: lot.id, condition: input.condition ?? 'ACCEPTED', commitmentId: null },
        quantity: input.quantity,
      });
      return { lotId: lot.id, balanceId: balance.id };
    },
    { name: 'test.place-stock' },
  );
  return response.body.result as PlacedStock;
}

/** Master data and inventory reads through the real HTTP API, as one signed-in user. */
export function catalogApi(app: Express, warehouseId: string, token: string) {
  const base = `/api/v1/warehouses/${warehouseId}`;
  const send = (method: 'post' | 'put', path: string, body: unknown, key: string = randomUUID()) =>
    request(app)[method](`${base}${path}`).set('Origin', ORIGIN).set('Cookie', cookieHeader(token)).set('Idempotency-Key', key).send(body as object);
  const get = (path: string) => request(app).get(`${base}${path}`).set('Cookie', cookieHeader(token));
  const result = <T>(res: Response, schema: { parse(value: unknown): T }): T => {
    if (res.status >= 300) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
    return schema.parse(commandResponseSchema.parse(res.body).result);
  };

  return {
    get,
    post: (path: string, body: unknown, key?: string) => send('post', path, body, key),
    put: (path: string, body: unknown, key?: string) => send('put', path, body, key),
    body: (res: Response): CommandResponse => commandResponseSchema.parse(res.body),

    async zone(code: string, name = `Zone ${code}`): Promise<Zone> {
      return result(await send('post', '/zones', { code, name }), zoneSchema);
    },
    async location(zoneId: string, code: string, overrides: Partial<Omit<CreateLocationRequest, 'zoneId' | 'code'>> = {}): Promise<Location> {
      const body: CreateLocationRequest = {
        zoneId,
        code,
        type: 'STORAGE',
        blocked: false,
        capabilities: [],
        unitCapacity: null,
        maxWeightG: null,
        spatial: EMPTY_SPATIAL,
        ...overrides,
      };
      return result(await send('post', '/locations', body), locationSchema);
    },
    async sku(code: string, overrides: Partial<Omit<CreateSkuRequest, 'code'>> = {}): Promise<Sku> {
      const body: CreateSkuRequest = {
        code,
        name: `SKU ${code}`,
        batchTracked: false,
        expiryTracked: false,
        requiredCapabilities: [],
        unitWeightG: null,
        unitCost: null,
        identifiers: [],
        ...overrides,
      };
      return result(await send('post', '/skus', body), skuSchema);
    },
  };
}
export type CatalogApi = ReturnType<typeof catalogApi>;

export interface TestTaskInput {
  type: TaskType;
  status?: TaskStatus;
  planned: number;
  confirmed?: number;
  skuId?: string | null;
  lotId?: string | null;
  sourceBalanceId?: string | null;
  destinationLocationId?: string | null;
  commitmentId?: string | null;
  assigneeUserId?: string | null;
}

/**
 * TEST-ONLY: inserts a task row inside a test command, standing in for the workflow commands that
 * will create tasks after `assertSourceClaimable` / `assertPlacement`. Started statuses get the
 * actor as assignee and `now` as start time.
 */
export async function insertTask(ctx: CommandContext, input: TestTaskInput): Promise<string> {
  const status = input.status ?? 'OPEN';
  const started = status !== 'OPEN' && status !== 'CANCELLED';
  const [row] = await ctx.manager.query<{ id: string }[]>(
    `INSERT INTO wms.tasks (warehouse_id, type, status, assignee_user_id, sku_id, lot_id, source_balance_id,
                            destination_location_id, commitment_id, planned, confirmed, started_at, created_at, updated_at, order_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13,
       (SELECT l.order_id FROM wms.commitments c JOIN wms.order_lines l ON l.id=c.order_line_id WHERE c.id=$9)) RETURNING id`,
    [
      ctx.warehouse.id,
      input.type,
      status,
      input.assigneeUserId ?? (started ? ctx.actor.userId : null),
      input.skuId ?? null,
      input.lotId ?? null,
      input.sourceBalanceId ?? null,
      input.destinationLocationId ?? null,
      input.commitmentId ?? null,
      input.planned,
      input.confirmed ?? 0,
      started ? ctx.now : null,
      ctx.now,
    ],
  );
  if (!row) throw new Error('task insert returned no row');
  return row.id;
}
