import { randomUUID } from 'node:crypto';
import {
  balanceListSchema,
  inventorySummarySchema,
  locationSchema,
  lotListSchema,
  movementListSchema,
  type Location,
  type Sku,
  type SkuStock,
  type Zone,
} from '@wms/contracts';
import type { Express } from 'express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDataSource } from '../../src/db/data-source.js';
import { readSnapshot } from '../../src/db/read-snapshot.js';
import { assertBackingWithinStock, assertSourceClaimable } from '../../src/modules/inventory/claims.js';
import { createCommitment, shiftCommitment } from '../../src/modules/inventory/commitments.js';
import {
  addStock,
  createAdjustmentLayer,
  createReceiptLayer,
  ensureBalance,
  identifyUnidentified,
  moveStock,
  removeStock,
  type BalanceRecord,
  type ReceiptLayerInput,
} from '../../src/modules/inventory/ledger.js';
import { assertPlacement } from '../../src/modules/inventory/placement.js';
import { eligibleStock } from '../../src/modules/inventory/stock-state.js';
import { createCommandRunner, type CommandContext, type CommandRunner } from '../../src/modules/operations/run-command.js';
import { buildApp, cookieHeader } from '../helpers/app.js';
import { createTestDataSource, isolatedTestUrl, truncateAll } from '../helpers/database.js';
import { PASSWORDS, seedFixtures, type Fixtures } from '../helpers/fixtures.js';
import {
  catalogApi,
  FixedClock,
  insertTask,
  placeStock,
  runTestCommand,
  signInActor,
  type Actor,
  type CatalogApi,
  type PlaceStockInput,
  type TestCommandOptions,
} from '../helpers/inventory.js';
import { expectInventoryInvariants, inventoryViolations } from '../helpers/inventory-oracle.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';

/**
 * INV-CORE inventory engine against real PostgreSQL: receipt layers, the movement ledger,
 * commitments, claims, eligibility and expiry, placement (AT-04, AT-23), concurrency and the
 * read models (FR-005). Primitives run inside TEST-ONLY commands through the real kernel; the
 * invariant oracle runs after every mutating scenario.
 */

const NOW = '2026-12-15T06:00:00.000Z';

const SQL = {
  INSUFFICIENT_PRIVILEGE: '42501',
  RESTRICT_VIOLATION: '23001',
  CHECK_VIOLATION: '23514',
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  READ_ONLY_TRANSACTION: '25006',
} as const;

interface Rejection {
  status?: number;
  code?: string;
  details?: unknown;
}

/** The error a promise rejects with: AppError status/code, or the SQLSTATE of a database error. */
async function rejection(promise: Promise<unknown>): Promise<Rejection> {
  try {
    await promise;
  } catch (error) {
    const { status, code, details } = error as Rejection;
    return { status, code, details };
  }
  throw new Error('Expected the promise to reject.');
}

describe('inventory engine', () => {
  let runtime: DataSource;
  let owner: DataSource;
  let observer: DataSource;
  let fixtures: Fixtures;
  let clock: FixedClock;
  let app: Express;
  let runner: CommandRunner;
  let manager: Actor;
  let worker: Actor;
  let otherManager: Actor;
  let api: CatalogApi;
  let zone: Zone;
  let rice: Sku;
  let rcv: Location;
  let s1: Location;
  let s2: Location;
  let pack: Location;

  beforeAll(async () => {
    runtime = createDataSource({ url: isolatedTestUrl('TEST_DATABASE_URL'), ssl: false, poolMax: 10 }, 'wms-test-inventory');
    owner = createTestDataSource('migrator');
    observer = createTestDataSource('runtime');
    await Promise.all([runtime.initialize(), owner.initialize(), observer.initialize()]);
  });
  afterAll(async () => {
    await Promise.all([runtime.destroy(), owner.destroy(), observer.destroy()]);
  });
  beforeEach(async () => {
    await truncateAll(owner);
    fixtures = await seedFixtures(runtime);
    clock = new FixedClock(new Date(NOW));
    app = buildApp(runtime, {}, clock);
    runner = createCommandRunner({ dataSource: runtime, clock });
    manager = await signInActor(app, runtime, 'manager', PASSWORDS.manager);
    worker = await signInActor(app, runtime, 'worker', PASSWORDS.worker);
    otherManager = await signInActor(app, runtime, 'other-manager', PASSWORDS.otherManager);
    api = catalogApi(app, fixtures.warehouseId, manager.token);
    zone = await api.zone('Z');
    rice = await api.sku('RICE', { unitWeightG: 1_000, unitCost: '12.5' });
    rcv = await api.location(zone.id, 'RCV-1', { type: 'RECEIVING' });
    s1 = await api.location(zone.id, 'S-1');
    s2 = await api.location(zone.id, 'S-2');
    pack = await api.location(zone.id, 'PACK-1', { type: 'PACKING' });
  });

  /** Runs `execute` as a DEMO command of the manager; resolves to the handler's (JSON) result. */
  async function run<R>(execute: (ctx: CommandContext) => Promise<R>, options?: TestCommandOptions): Promise<R> {
    return (await runTestCommand(runner, fixtures.warehouseId, manager, execute, options)).body.result as R;
  }
  const place = (skuId: string, locationId: string, quantity: number, extra: Partial<PlaceStockInput> = {}) =>
    placeStock(runner, fixtures.warehouseId, manager, { skuId, locationId, quantity, ...extra });
  async function fixtureLine(ctx: CommandContext, sourceBalanceId: string, quantity: number) {
    const [source] = await ctx.manager.query<{sku_id:string}[]>('SELECT l.sku_id FROM wms.inventory_balances b JOIN wms.lots l ON l.id=b.lot_id WHERE b.id=$1',[sourceBalanceId]);
    const id=randomUUID(),line=randomUUID();
    await ctx.manager.query("INSERT INTO wms.orders(id,warehouse_id,code,lifecycle,demand_date,created_at,updated_at) VALUES($1,$2,$3,'RESERVED',$4,$5,$5)",[id,ctx.warehouse.id,id.toUpperCase(),ctx.businessDate,ctx.now]);
    await ctx.manager.query('INSERT INTO wms.order_lines(id,warehouse_id,order_id,sku_id,requested,created_at) VALUES($1,$2,$3,$4,$5,$6)',[line,ctx.warehouse.id,id,source!.sku_id,quantity,ctx.now]);
    return line;
  }
  const commit = (sourceBalanceId: string, quantity: number) =>
    run(async (ctx) => createCommitment(ctx, { orderLineId: await fixtureLine(ctx,sourceBalanceId,quantity), sourceBalanceId, quantity }));
  const count = async (table: string) => (await owner.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.${table}`))[0]!.n;
  const quantityOf = async (balanceId: string) =>
    (await owner.query<{ quantity: number }[]>(`SELECT quantity FROM wms.inventory_balances WHERE id = $1`, [balanceId]))[0]?.quantity;
  const historyCounts = async () => ({
    operations: await count('operations'),
    audit: await count('audit_events'),
    movements: await count('inventory_movements'),
    balances: await count('inventory_balances'),
    lots: await count('lots'),
    commitments: await count('commitments'),
    tasks: await count('tasks'),
  });
  const commitmentOf = async (id: string) =>
    (await owner.query<Record<string, number>[]>(`SELECT q, s, f, d, h, r FROM wms.commitments WHERE id = $1`, [id]))[0];
  /** TEST-ONLY exception row; `arrivalAt` is passed as text so it can carry microseconds. */
  const openException = (input: { balanceId?: string; locationId?: string; unidentified?: number; arrivalAt?: string }) =>
    run(async (ctx) => {
      const arrival = input.unidentified ? (input.arrivalAt ?? ctx.now.toISOString()) : null;
      const [row] = await ctx.manager.query<{ id: string }[]>(
        `INSERT INTO wms.exceptions (warehouse_id, type, location_id, balance_id, unidentified_quantity, arrival_at, created_at, updated_at)
         VALUES ($1, 'TEST_EXCEPTION', $2, $3, $4, $5::timestamptz, $6, $6) RETURNING id`,
        [ctx.warehouse.id, input.locationId ?? null, input.balanceId ?? null, input.unidentified ?? null, arrival, ctx.now],
      );
      return row!.id;
    });
  const summaryOf = async (skuId: string, actorApi: CatalogApi = api): Promise<SkuStock> => {
    const summary = inventorySummarySchema.parse((await actorApi.get(`/inventory/summary?skuId=${skuId}`)).body);
    return summary.skus[0]!;
  };

  /**
   * Starts `commands` while the DEMO warehouse row is locked, waits until PostgreSQL reports all of
   * them blocked behind it, then releases: they run strictly one after another on the warehouse lock.
   */
  async function race(commands: (() => Promise<unknown>)[]): Promise<PromiseSettledResult<unknown>[]> {
    const lock = await holdLock(owner, `SELECT id FROM wms.warehouses WHERE id = $1 FOR UPDATE`, [fixtures.warehouseId]);
    try {
      const pending = commands.map((command) => track(command()));
      await lockWaiters(observer, commands.length, pending);
      await release(lock, 'commit');
      return await Promise.allSettled(pending.map((p) => p.promise));
    } finally {
      await release(lock, 'rollback');
    }
  }
  const outcomes = (results: PromiseSettledResult<unknown>[]) =>
    results
      .map((result) => (result.status === 'fulfilled' ? 'OK' : (result.reason as Rejection).code))
      .sort();

  // ---------------------------------------------------------------- receipt layers
  describe('receipt layers (D-019, BP-11)', () => {
    it('creates one immutable layer per receipt and enforces tracking metadata in the application and the database', async () => {
      const milk = await api.sku('MILK', { batchTracked: true, expiryTracked: true });
      const a = await place(milk.id, s1.id, 10, { batchCode: 'B1', expiryDate: '2027-01-31' });
      const b = await place(milk.id, s1.id, 5, { batchCode: 'B1', expiryDate: '2027-01-31' });
      // Layers are never merged: the same batch received twice is two layers and two balances.
      expect(a.lotId).not.toBe(b.lotId);
      expect(a.balanceId).not.toBe(b.balanceId);

      const base = { skuId: milk.id, batchCode: 'B2', expiryDate: '2027-01-31' };
      const cases: [Partial<ReceiptLayerInput>, Rejection][] = [
        [{ batchCode: null }, { status: 400, code: 'VALIDATION_FAILED' }],
        [{ expiryDate: null }, { status: 400, code: 'VALIDATION_FAILED' }],
        [{ expiryDate: '31-01-2027' }, { status: 400, code: 'VALIDATION_FAILED' }],
        [{ batchCode: 'B1', expiryDate: '2027-02-28' }, { status: 409, code: 'TRACKING_CONFLICT' }],
        [{ receivedAt: new Date('2026-12-15T06:00:01.000Z') }, { status: 400, code: 'VALIDATION_FAILED' }],
        [{ skuId: rice.id }, { status: 400, code: 'VALIDATION_FAILED' }],
        [{ skuId: randomUUID() }, { status: 404, code: 'NOT_FOUND' }],
      ];
      for (const [input, expected] of cases) {
        expect(await rejection(run((ctx) => createReceiptLayer(ctx, { ...base, ...input }))), JSON.stringify(input)).toMatchObject(expected);
      }

      // The database enforces the same rules when the application is bypassed.
      const insertLot = (batch: string | null, expiry: string | null) =>
        owner.query(
          `INSERT INTO wms.lots (warehouse_id, sku_id, origin, batch_code, expiry_date, received_at, operation_id, created_at)
           VALUES ($1, $2, 'RECEIPT', $3, $4, now(), gen_random_uuid(), now())`,
          [fixtures.warehouseId, milk.id, batch, expiry],
        );
      expect((await rejection(insertLot('B1', '2027-03-31'))).code).toBe(SQL.CHECK_VIOLATION);
      expect((await rejection(insertLot(null, '2027-03-31'))).code).toBe(SQL.CHECK_VIOLATION);

      // Layers are append-only history.
      expect((await rejection(runtime.query(`UPDATE wms.lots SET batch_code = 'X'`))).code).toBe(SQL.INSUFFICIENT_PRIVILEGE);
      expect((await rejection(runtime.query(`DELETE FROM wms.lots`))).code).toBe(SQL.INSUFFICIENT_PRIVILEGE);
      expect((await rejection(owner.query(`UPDATE wms.lots SET received_at = now()`))).code).toBe(SQL.RESTRICT_VIOLATION);
      expect(await count('lots')).toBe(2);
      await expectInventoryInvariants(owner);
    });

    it('history rows need a committed operation: a lot without one fails at COMMIT (deferred FK)', async () => {
      const failed = await rejection(
        runtime.transaction((m) =>
          m.query(
            `INSERT INTO wms.lots (warehouse_id, sku_id, origin, received_at, operation_id, created_at)
             VALUES ($1, $2, 'RECEIPT', now(), gen_random_uuid(), now())`,
            [fixtures.warehouseId, rice.id],
          ),
        ),
      );
      expect(failed.code).toBe(SQL.FOREIGN_KEY_VIOLATION);
      expect(await count('lots')).toBe(0);
    });
  });

  // ---------------------------------------------------------------- ledger
  describe('movement ledger (D-019, INV-01, INV-02)', () => {
    it('conserves every unit through receipt, QC, putaway and loss, and explains each change', async () => {
      const ids = await run(async (ctx) => {
        const lot = await createReceiptLayer(ctx, { skuId: rice.id, batchCode: null, expiryDate: null });
        const received = await addStock(ctx, {
          type: 'RECEIPT',
          to: { locationId: rcv.id, lotId: lot.id, condition: 'PENDING_QC', commitmentId: null },
          quantity: 100,
        });
        const accepted = await moveStock(ctx, {
          type: 'QC',
          fromBalanceId: received.balance.id,
          to: { locationId: rcv.id, condition: 'ACCEPTED', commitmentId: null },
          quantity: 100,
        });
        const first = await moveStock(ctx, {
          type: 'PUTAWAY',
          fromBalanceId: accepted.destination.id,
          to: { locationId: s1.id, condition: 'ACCEPTED', commitmentId: null },
          quantity: 60,
        });
        const second = await moveStock(ctx, {
          type: 'PUTAWAY',
          fromBalanceId: accepted.destination.id,
          to: { locationId: s2.id, condition: 'ACCEPTED', commitmentId: null },
          quantity: 40,
        });
        await removeStock(ctx, { type: 'ADJUSTMENT_LOSS', fromBalanceId: second.destination.id, quantity: 5, unitCostSnapshot: '12.5' });
        return { lotId: lot.id, s1: first.destination.id, s2: second.destination.id, operationId: ctx.operationId };
      });

      // Zero balances are retained for identity but hidden by default.
      const visible = balanceListSchema.parse((await api.get(`/inventory/balances?skuId=${rice.id}`)).body);
      expect(visible.items.map((b) => [b.locationCode, b.condition, b.quantity]).sort()).toEqual([
        ['S-1', 'ACCEPTED', 60],
        ['S-2', 'ACCEPTED', 35],
      ]);
      const all = balanceListSchema.parse((await api.get(`/inventory/balances?skuId=${rice.id}&includeEmpty=true`)).body);
      expect(all.page.total).toBe(4);

      expect(await summaryOf(rice.id)).toMatchObject({ physical: 95, eligible: 95, available: 95, reserved: 0, restricted: 0 });

      const movements = movementListSchema.parse((await api.get(`/inventory/movements?lotId=${ids.lotId}`)).body);
      expect(movements.items.map((m) => m.type).sort()).toEqual(['ADJUSTMENT_LOSS', 'PUTAWAY', 'PUTAWAY', 'QC', 'RECEIPT']);
      for (const movement of movements.items) {
        expect(movement).toMatchObject({
          operationId: ids.operationId,
          command: 'test.inventory',
          actor: { userId: manager.userId, displayName: 'Test Manager' },
          createdAt: NOW,
          skuCode: 'RICE',
        });
      }
      const loss = movements.items.find((m) => m.type === 'ADJUSTMENT_LOSS')!;
      expect(loss).toMatchObject({ quantity: 5, unitCostSnapshot: '12.5', destination: null, source: { locationCode: 'S-2' } });

      const lots = lotListSchema.parse((await api.get(`/lots?skuId=${rice.id}`)).body);
      expect(lots.items).toEqual([expect.objectContaining({ id: ids.lotId, physical: 95, expired: false, receivedAt: NOW })]);
      await expectInventoryInvariants(owner);
    });

    it('rejects a withdrawal beyond the recorded quantity and rolls the whole command back (AT-16)', async () => {
      const { balanceId } = await place(rice.id, s1.id, 10);
      const before = await historyCounts();
      const failed = await rejection(
        run(async (ctx) => {
          await moveStock(ctx, { type: 'PUTAWAY', fromBalanceId: balanceId, to: { locationId: s2.id, condition: 'ACCEPTED', commitmentId: null }, quantity: 4 });
          await removeStock(ctx, { type: 'ADJUSTMENT_LOSS', fromBalanceId: balanceId, quantity: 7 });
        }),
      );
      expect(failed).toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK', details: { quantity: 6, requested: 7 } });
      // Nothing of the command remains: no movement, no new destination balance, no operation.
      expect(await historyCounts()).toEqual(before);
      expect(await quantityOf(balanceId)).toBe(10);

      // The database refuses a negative balance even when the application check is bypassed.
      const bypass = await rejection(
        run(async (ctx) => {
          const [lot] = await ctx.manager.query<{ lot_id: string }[]>(`SELECT lot_id FROM wms.inventory_balances WHERE id = $1`, [balanceId]);
          await ctx.manager.query(
            `INSERT INTO wms.inventory_movements (warehouse_id, operation_id, type, lot_id, quantity, source_balance_id, created_at)
             VALUES ($1, $2, 'ADJUSTMENT_LOSS', $3, 11, $4, $5)`,
            [ctx.warehouse.id, ctx.operationId, lot!.lot_id, balanceId, ctx.now],
          );
        }),
      );
      expect(bypass.code).toBe(SQL.CHECK_VIOLATION);
      expect(await historyCounts()).toEqual(before);
      await expectInventoryInvariants(owner);
    });

    it('replays a retried command without moving stock twice (AT-14)', async () => {
      const key = randomUUID();
      const layer = (ctx: CommandContext) =>
        createReceiptLayer(ctx, { skuId: rice.id, batchCode: null, expiryDate: null }).then((lot) =>
          addStock(ctx, { type: 'RECEIPT', to: { locationId: s1.id, lotId: lot.id, condition: 'ACCEPTED', commitmentId: null }, quantity: 7 }),
        );
      const first = await runTestCommand(runner, fixtures.warehouseId, manager, layer, { key });
      const retry = await runTestCommand(runner, fixtures.warehouseId, manager, layer, { key });
      expect(retry.body).toEqual({ ...first.body, replayed: true });
      expect(await count('inventory_movements')).toBe(1);
      expect((await summaryOf(rice.id)).physical).toBe(7);
    });

    it('denies direct stock edits: balances start empty and change only through movements', async () => {
      const { balanceId, lotId } = await place(rice.id, s1.id, 10);
      for (const sql of [
        `UPDATE wms.inventory_balances SET quantity = 11`,
        `DELETE FROM wms.inventory_balances`,
        `TRUNCATE wms.inventory_balances`,
        `UPDATE wms.inventory_movements SET quantity = 1`,
        `DELETE FROM wms.inventory_movements`,
      ]) {
        expect((await rejection(runtime.query(sql))).code, sql).toBe(SQL.INSUFFICIENT_PRIVILEGE);
      }
      // A new balance row cannot carry stock that no movement explains.
      const seeded = await rejection(
        runtime.query(
          `INSERT INTO wms.inventory_balances (warehouse_id, location_id, lot_id, condition, quantity, created_at, updated_at)
           VALUES ($1, $2, $3, 'ACCEPTED', 50, now(), now())`,
          [fixtures.warehouseId, s2.id, lotId],
        ),
      );
      expect(seeded.code).toBe(SQL.CHECK_VIOLATION);
      // Even the owner cannot delete balances or rewrite their identity or the ledger.
      for (const sql of [
        `DELETE FROM wms.inventory_balances`,
        `UPDATE wms.inventory_balances SET condition = 'DAMAGED'`,
        `UPDATE wms.inventory_balances SET location_id = '${s2.id}'`,
        `UPDATE wms.inventory_movements SET quantity = 1`,
      ]) {
        expect((await rejection(owner.query(sql))).code, sql).toBe(SQL.RESTRICT_VIOLATION);
      }
      expect(await quantityOf(balanceId)).toBe(10);
      await expectInventoryInvariants(owner);
    });

    it('keeps one balance per identity: "no commitment" is a single identity (NULLS NOT DISTINCT)', async () => {
      const { balanceId, lotId } = await place(rice.id, s1.id, 10);
      const identity = { locationId: s1.id, lotId, condition: 'ACCEPTED' as const, commitmentId: null };
      expect((await run((ctx) => ensureBalance(ctx, identity))).id).toBe(balanceId);
      const duplicate = await rejection(
        runtime.query(
          `INSERT INTO wms.inventory_balances (warehouse_id, location_id, lot_id, condition, commitment_id, created_at, updated_at)
           VALUES ($1, $2, $3, 'ACCEPTED', NULL, now(), now())`,
          [fixtures.warehouseId, s1.id, lotId],
        ),
      );
      expect(duplicate.code).toBe(SQL.UNIQUE_VIOLATION);
      // Another condition of the same layer at the same place is another balance.
      const damaged = await run((ctx) => ensureBalance(ctx, { ...identity, condition: 'DAMAGED' }));
      expect(damaged).toMatchObject({ quantity: 0, version: 0 });
      expect(damaged.id).not.toBe(balanceId);
    });

    it('rejects movements with an invalid endpoint shape, quantity, reference or cost', async () => {
      const { balanceId, lotId } = await place(rice.id, s1.id, 10);
      const other = await place(rice.id, s1.id, 5);
      const insert = (type: string, quantity: number, source: string | null, destination: string | null, extra = '', lot = lotId) =>
        rejection(
          run((ctx) =>
            ctx.manager.query(
              `INSERT INTO wms.inventory_movements (warehouse_id, operation_id, type, lot_id, quantity, source_balance_id,
                 destination_balance_id, unit_cost_snapshot, created_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, ${extra || 'NULL'}, $8)`,
              [ctx.warehouse.id, ctx.operationId, type, lot, quantity, source, destination, ctx.now],
            ),
          ),
        );
      expect((await insert('RECEIPT', 1, balanceId, null)).code).toBe(SQL.CHECK_VIOLATION);
      expect((await insert('DISPATCH', 1, null, balanceId)).code).toBe(SQL.CHECK_VIOLATION);
      expect((await insert('PUTAWAY', 1, balanceId, balanceId)).code).toBe(SQL.CHECK_VIOLATION);
      expect((await insert('PUTAWAY', 1, balanceId, null)).code).toBe(SQL.CHECK_VIOLATION);
      expect((await insert('IDENTIFICATION', 1, null, balanceId)).code).toBe(SQL.CHECK_VIOLATION);
      expect((await insert('ADJUSTMENT_GAIN', 0, null, balanceId)).code).toBe(SQL.CHECK_VIOLATION);
      expect((await insert('ADJUSTMENT_GAIN', 1, null, balanceId, `'1.00'`)).code).toBe(SQL.CHECK_VIOLATION);
      expect((await insert('ADJUSTMENT_LOSS', 1, balanceId, null, `'-1'`)).code).toBe(SQL.CHECK_VIOLATION);
      // Both endpoints must hold the movement's own layer.
      expect((await insert('ADJUSTMENT_LOSS', 1, other.balanceId, null)).code).toBe(SQL.FOREIGN_KEY_VIOLATION);
      expect((await insert('PUTAWAY', 1, balanceId, other.balanceId)).code).toBe(SQL.FOREIGN_KEY_VIOLATION);
      expect(await count('inventory_movements')).toBe(2);
      await expectInventoryInvariants(owner);
    });

    it('scopes every reference to the command warehouse (application 404, composite foreign keys)', async () => {
      const otherApi = catalogApi(app, fixtures.otherWarehouseId, otherManager.token);
      const otherZone = await otherApi.zone('Z');
      const foreignLocation = await otherApi.location(otherZone.id, 'S-1');
      const { balanceId, lotId } = await place(rice.id, s1.id, 10);

      expect(
        await rejection(run((ctx) => ensureBalance(ctx, { locationId: foreignLocation.id, lotId, condition: 'ACCEPTED', commitmentId: null }))),
      ).toMatchObject({ status: 404, code: 'NOT_FOUND' });
      const viaSql = await rejection(
        run((ctx) =>
          ctx.manager.query(
            `INSERT INTO wms.inventory_balances (warehouse_id, location_id, lot_id, condition, created_at, updated_at)
             VALUES ($1, $2, $3, 'ACCEPTED', $4, $4)`,
            [ctx.warehouse.id, foreignLocation.id, lotId, ctx.now],
          ),
        ),
      );
      expect(viaSql.code).toBe(SQL.FOREIGN_KEY_VIOLATION);

      // A command of the other warehouse cannot see or move DEMO stock, nor reserve it.
      const asOther = <R>(execute: (ctx: CommandContext) => Promise<R>) =>
        runTestCommand(runner, fixtures.otherWarehouseId, otherManager, execute);
      expect(await rejection(asOther((ctx) => removeStock(ctx, { type: 'ADJUSTMENT_LOSS', fromBalanceId: balanceId, quantity: 1 })))).toMatchObject({
        status: 404,
      });
      expect(
        await rejection(asOther((ctx) => createCommitment(ctx, { orderLineId: randomUUID(), sourceBalanceId: balanceId, quantity: 1 }))),
      ).toMatchObject({ status: 404 });
      expect(await rejection(asOther((ctx) => assertPlacement(ctx, { locationId: s1.id, skuId: rice.id, quantity: 1, mode: 'NEW_CLAIM' })))).toMatchObject({
        status: 404,
      });
      expect(await quantityOf(balanceId)).toBe(10);
      await expectInventoryInvariants(owner);
    });
  });

  // ---------------------------------------------------------------- commitments
  describe('commitments (D-020, INV-03, INV-05)', () => {
    it('reserves only eligible, available stock and explains why stock is ineligible', async () => {
      const stored = await place(rice.id, s1.id, 100);
      const pending = await place(rice.id, rcv.id, 20, { condition: 'PENDING_QC' });

      const commitment = await commit(stored.balanceId, 30);
      expect(commitment).toMatchObject({ q: 30, s: 30, f: 0, d: 0, h: 0, r: 0, version: 1, sourceBalanceId: stored.balanceId });
      expect(await rejection(commit(stored.balanceId, 71))).toMatchObject({
        status: 409,
        code: 'INSUFFICIENT_STOCK',
        details: { available: 70, requested: 71 },
      });
      expect(await rejection(commit(pending.balanceId, 1))).toMatchObject({
        status: 409,
        code: 'INELIGIBLE_STOCK',
        details: { reasons: ['NOT_ACCEPTED', 'NOT_STORAGE'] },
      });
      expect(await summaryOf(rice.id)).toMatchObject({ physical: 120, eligible: 100, reserved: 30, available: 70 });
      const [audit] = await owner.query<{ action: string; after: Record<string, unknown> }[]>(
        `SELECT action, after FROM wms.audit_events WHERE entity_id = $1`,
        [commitment.id],
      );
      expect(audit).toMatchObject({ action: 'commitment.create', after: { q: 30, s: 30, sourceBalanceId: stored.balanceId } });
      await expectInventoryInvariants(owner);
    });

    it('moves F only together with the matching custody movement, checked at COMMIT', async () => {
      const { balanceId } = await place(rice.id, s1.id, 100);
      const commitment = await commit(balanceId, 30);
      const custody = { locationId: pack.id, condition: 'ACCEPTED' as const, commitmentId: commitment.id };

      // Pick 10: S→F with the PICK move into the commitment's custody, in one command.
      clock.set('2026-12-15T06:01:00.000Z');
      const picked = await run(async (ctx) => {
        const { destination } = await moveStock(ctx, { type: 'PICK', fromBalanceId: balanceId, to: custody, quantity: 10 });
        await shiftCommitment(ctx, { commitmentId: commitment.id, from: 'S', to: 'F', quantity: 10 });
        return destination;
      });
      expect(await commitmentOf(commitment.id)).toEqual({ q: 30, s: 20, f: 10, d: 0, h: 0, r: 0 });

      // F without custody, or custody without F, cannot commit (deferred constraint trigger).
      const before = await historyCounts();
      expect((await rejection(run((ctx) => shiftCommitment(ctx, { commitmentId: commitment.id, from: 'S', to: 'F', quantity: 5 })))).code).toBe(
        SQL.CHECK_VIOLATION,
      );
      expect(
        (await rejection(run((ctx) => moveStock(ctx, { type: 'PICK', fromBalanceId: balanceId, to: custody, quantity: 5 })))).code,
      ).toBe(SQL.CHECK_VIOLATION);
      expect(await historyCounts()).toEqual(before);

      // Dispatch: F→H with the removal of the custody.
      clock.set('2026-12-15T06:02:00.000Z');
      await run(async (ctx) => {
        await removeStock(ctx, { type: 'DISPATCH', fromBalanceId: picked.id, quantity: 10 });
        await shiftCommitment(ctx, { commitmentId: commitment.id, from: 'F', to: 'H', quantity: 10 });
      });
      expect(await commitmentOf(commitment.id)).toEqual({ q: 30, s: 20, f: 0, d: 0, h: 10, r: 0 });
      expect(await summaryOf(rice.id)).toMatchObject({ physical: 90, reserved: 20, available: 70, fulfilmentCustody: 0 });

      const audits = await owner.query<{ action: string; before: unknown; after: unknown }[]>(
        `SELECT action, before, after FROM wms.audit_events WHERE entity_id = $1 ORDER BY created_at`,
        [commitment.id],
      );
      expect(audits.map((a) => a.action)).toEqual(['commitment.create', 'commitment.s-to-f', 'commitment.f-to-h']);
      expect(audits[2]).toMatchObject({ before: { s: 20, f: 10, h: 0 }, after: { s: 20, f: 0, h: 10 } });
      await expectInventoryInvariants(owner);
    });

    it('allows only the architecture transitions, keeps Q fixed and retains every commitment', async () => {
      const { balanceId } = await place(rice.id, s1.id, 100);
      const commitment = await commit(balanceId, 30);
      for (const [from, to] of [
        ['S', 'H'],
        ['F', 'S'],
        ['D', 'S'],
        ['R', 'S'],
        ['H', 'F'],
        ['D', 'F'],
      ] as const) {
        expect(await rejection(run((ctx) => shiftCommitment(ctx, { commitmentId: commitment.id, from, to, quantity: 1 }))), `${from}→${to}`).toMatchObject({
          status: 409,
          code: 'INVALID_TRANSITION',
        });
      }
      expect(await rejection(run((ctx) => shiftCommitment(ctx, { commitmentId: commitment.id, from: 'S', to: 'R', quantity: 31 })))).toMatchObject({
        status: 409,
        code: 'INVALID_TRANSITION',
        details: { bucket: 'S', held: 30, requested: 31 },
      });
      // Fixture enters cancellation before releasing its order demand.
      await run(async (ctx) => {
        await ctx.manager.query("UPDATE wms.orders SET lifecycle='CANCELLING' WHERE id IN (SELECT order_id FROM wms.order_lines WHERE id IN (SELECT order_line_id FROM wms.commitments WHERE id=$1))",[commitment.id]);
        await shiftCommitment(ctx, { commitmentId: commitment.id, from: 'S', to: 'D', quantity: 5 });
        await shiftCommitment(ctx, { commitmentId: commitment.id, from: 'S', to: 'R', quantity: 25 });
        await shiftCommitment(ctx, { commitmentId: commitment.id, from: 'D', to: 'R', quantity: 5 });
      });
      expect(await commitmentOf(commitment.id)).toEqual({ q: 30, s: 0, f: 0, d: 0, h: 0, r: 30 });
      expect((await summaryOf(rice.id)).available).toBe(100);

      expect((await rejection(runtime.query(`UPDATE wms.commitments SET q = 31, r = 31`))).code).toBe(SQL.RESTRICT_VIOLATION);
      expect((await rejection(runtime.query(`UPDATE wms.commitments SET s = s + 1`))).code).toBe(SQL.CHECK_VIOLATION);
      expect((await rejection(runtime.query(`DELETE FROM wms.commitments`))).code).toBe(SQL.INSUFFICIENT_PRIVILEGE);
      expect((await rejection(owner.query(`DELETE FROM wms.commitments`))).code).toBe(SQL.RESTRICT_VIOLATION);
      expect(await count('commitments')).toBe(1);
      await expectInventoryInvariants(owner);
    });

    it('AT-09 primitives: stock 100, committed 80, authorized loss 30 → on-hand 70, available 0, deficit 10', async () => {
      const { balanceId } = await place(rice.id, s1.id, 100);
      const commitment = await commit(balanceId, 80);
      const loss = (ctx: CommandContext) =>
        removeStock(ctx, { type: 'ADJUSTMENT_LOSS', fromBalanceId: balanceId, quantity: 30, unitCostSnapshot: '12.5' });

      // A loss that leaves S without physical backing is refused unless the commitment is revalidated.
      expect(
        await rejection(
          run(async (ctx) => {
            await loss(ctx);
            await assertBackingWithinStock(ctx, balanceId);
          }),
        ),
      ).toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK', details: { quantity: 70, reserved: 80 } });
      expect(await quantityOf(balanceId)).toBe(100);

      // The adjustment moves the unbacked part of S to D in the same command.
      await run(async (ctx) => {
        await loss(ctx);
        await shiftCommitment(ctx, { commitmentId: commitment.id, from: 'S', to: 'D', quantity: 10 });
        await assertBackingWithinStock(ctx, balanceId);
      });
      expect(await summaryOf(rice.id)).toMatchObject({ physical: 70, eligible: 70, reserved: 70, available: 0, deficit: 10 });
      expect(await commitmentOf(commitment.id)).toEqual({ q: 80, s: 70, f: 0, d: 10, h: 0, r: 0 });
      await expectInventoryInvariants(owner);
    });
  });

  // ---------------------------------------------------------------- claims
  describe('source claims (D-021)', () => {
    it('keeps S plus independent task claims within the balance; a PICK claim is its S, never counted twice', async () => {
      const received = await place(rice.id, rcv.id, 100);
      const putaway = (quantity: number) =>
        run(async (ctx) => {
          const source = await assertSourceClaimable(ctx, { balanceId: received.balanceId, quantity });
          return insertTask(ctx, { type: 'PUTAWAY', skuId: rice.id, lotId: source.lotId, sourceBalanceId: source.id, planned: quantity });
        });
      await putaway(60);
      expect(await rejection(putaway(41))).toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK', details: { claimed: 60, requested: 41 } });
      await putaway(40);

      const stored = await place(rice.id, s1.id, 100);
      const commitment = await commit(stored.balanceId, 30);
      await run((ctx) =>
        insertTask(ctx, {
          type: 'PICK',
          skuId: rice.id,
          lotId: stored.lotId,
          sourceBalanceId: stored.balanceId,
          destinationLocationId: pack.id,
          commitmentId: commitment.id,
          planned: 30,
        }),
      );
      const balances = balanceListSchema.parse((await api.get(`/inventory/balances?lotId=${stored.lotId}`)).body);
      expect(balances.items[0]).toMatchObject({ quantity: 100, reserved: 30, claimed: 0, available: 70, eligible: true });
      expect(await rejection(run((ctx) => assertSourceClaimable(ctx, { balanceId: stored.balanceId, quantity: 71 })))).toMatchObject({
        status: 409,
        code: 'INSUFFICIENT_STOCK',
      });
      await run((ctx) => assertSourceClaimable(ctx, { balanceId: stored.balanceId, quantity: 70 }));
      await expectInventoryInvariants(owner);
    });
  });

  // ---------------------------------------------------------------- eligibility and expiry
  describe('eligibility, expiry and allocation order (BP-05, BP-06, BP-07)', () => {
    it('evaluates expiry on each warehouse local business date: expiry ≤ today is expired', async () => {
      const otherApi = catalogApi(app, fixtures.otherWarehouseId, otherManager.token);
      const milk = await api.sku('MILK', { expiryTracked: true });
      const otherMilk = await otherApi.sku('MILK', { expiryTracked: true });
      const otherLocation = await otherApi.location((await otherApi.zone('Z')).id, 'S-1');
      const today = await place(milk.id, s1.id, 10, { expiryDate: '2026-12-16' });
      const tomorrow = await place(milk.id, s2.id, 10, { expiryDate: '2026-12-17' });
      const otherToday = await placeStock(runner, fixtures.otherWarehouseId, otherManager, {
        skuId: otherMilk.id,
        locationId: otherLocation.id,
        quantity: 10,
        expiryDate: '2026-12-16',
      });
      // Reserved while still valid (DEMO business date 2026-12-15).
      await commit(today.balanceId, 4);

      // 19:00 UTC is 00:30 on 2026-12-16 in Asia/Kolkata (DEMO) and still 2026-12-15 in UTC (OTHER).
      clock.set('2026-12-15T19:00:00.000Z');
      const demo = inventorySummarySchema.parse((await api.get(`/inventory/summary?skuId=${milk.id}`)).body);
      expect(demo.businessDate).toBe('2026-12-16');
      // Expired backing is reported, not converted, by a read.
      expect(demo.skus[0]).toMatchObject({ physical: 20, eligible: 10, expired: 10, reserved: 4, reservedIneligible: 4, available: 10 });
      const other = inventorySummarySchema.parse((await otherApi.get(`/inventory/summary?skuId=${otherMilk.id}`)).body);
      expect(other.businessDate).toBe('2026-12-15');
      expect(other.skus[0]).toMatchObject({ physical: 10, eligible: 10, expired: 0, available: 10 });

      expect(await rejection(commit(today.balanceId, 1))).toMatchObject({ status: 409, code: 'INELIGIBLE_STOCK', details: { reasons: ['EXPIRED'] } });
      await commit(tomorrow.balanceId, 1);
      await runTestCommand(runner, fixtures.otherWarehouseId, otherManager, async (ctx) =>
        createCommitment(ctx, { orderLineId: await fixtureLine(ctx,otherToday.balanceId,1), sourceBalanceId: otherToday.balanceId, quantity: 1 }),
      );
      const lots = lotListSchema.parse((await api.get(`/lots?skuId=${milk.id}`)).body);
      expect(Object.fromEntries(lots.items.map((lot) => [lot.expiryDate, lot.expired]))).toEqual({ '2026-12-16': true, '2026-12-17': false });
      await expectInventoryInvariants(owner);
    });

    it('reports the local date of the warehouse from midnight to 05:30 in India, while UTC has the day before', async () => {
      const otherApi = catalogApi(app, fixtures.otherWarehouseId, otherManager.token);
      const businessDate = async (from: typeof api) => inventorySummarySchema.parse((await from.get('/inventory/summary')).body).businessDate;
      for (const [instant, india, utc] of [
        ['2026-12-15T18:29:59.999Z', '2026-12-15', '2026-12-15'],
        ['2026-12-15T18:30:00.000Z', '2026-12-16', '2026-12-15'],
        ['2026-12-15T21:41:00.000Z', '2026-12-16', '2026-12-15'],
        ['2026-12-15T23:59:59.999Z', '2026-12-16', '2026-12-15'],
        ['2026-12-16T00:00:00.000Z', '2026-12-16', '2026-12-16'],
      ] as const) {
        clock.set(instant);
        expect([instant, await businessDate(api), await businessDate(otherApi)]).toEqual([instant, india, utc]);
      }
    });

    it('orders eligible stock FEFO (expiry, receipt time) or FIFO and skips ineligible or fully used balances', async () => {
      const milk = await api.sku('MILK', { expiryTracked: true });
      const at = (iso: string) => new Date(`${iso}T08:00:00.000Z`);
      const l1 = await place(milk.id, s1.id, 5, { expiryDate: '2027-03-01', receivedAt: at('2026-12-01') });
      const l2 = await place(milk.id, s1.id, 5, { expiryDate: '2027-02-01', receivedAt: at('2026-12-10') });
      const l3 = await place(milk.id, s1.id, 5, { expiryDate: '2027-02-01', receivedAt: at('2026-12-05') });
      const frozen = await place(milk.id, s1.id, 5, { expiryDate: '2027-01-15', receivedAt: at('2026-12-02') });
      const reserved = await place(milk.id, s1.id, 5, { expiryDate: '2027-01-10', receivedAt: at('2026-12-02') });
      const damaged = await place(milk.id, s1.id, 5, { expiryDate: '2027-01-05', receivedAt: at('2026-12-02'), condition: 'DAMAGED' });
      await openException({ balanceId: frozen.balanceId });
      await commit(reserved.balanceId, 5);

      const order = (skuId: string) =>
        readSnapshot(runtime, async (db) => (await eligibleStock(db, fixtures.warehouseId, skuId, '2026-12-15')).map((b) => b.id));
      expect(await order(milk.id)).toEqual([l3.balanceId, l2.balanceId, l1.balanceId]);

      const r1 = await place(rice.id, s2.id, 5, { receivedAt: at('2026-12-10') });
      const r2 = await place(rice.id, s2.id, 5, { receivedAt: at('2026-12-01') });
      expect(await order(rice.id)).toEqual([r2.balanceId, r1.balanceId]);

      const balances = balanceListSchema.parse((await api.get(`/inventory/balances?skuId=${milk.id}`)).body);
      const byId = Object.fromEntries(balances.items.map((b) => [b.id, b]));
      expect(byId[frozen.balanceId]).toMatchObject({ eligible: false, ineligibleReasons: ['FROZEN'], available: 0 });
      expect(byId[damaged.balanceId]).toMatchObject({ eligible: false, ineligibleReasons: ['NOT_ACCEPTED'] });
      expect(byId[reserved.balanceId]).toMatchObject({ eligible: true, reserved: 5, available: 0 });
      expect(await summaryOf(milk.id)).toMatchObject({ physical: 30, eligible: 20, frozen: 5, restricted: 5, reserved: 5, available: 15 });
      expect(await rejection(commit(frozen.balanceId, 1))).toMatchObject({ code: 'INELIGIBLE_STOCK', details: { reasons: ['FROZEN'] } });
      await expectInventoryInvariants(owner);
    });
  });

  // ---------------------------------------------------------------- placement
  describe('placement (AT-04, AT-23, FR-001, FR-023)', () => {
    /** Validates a new incoming claim and records it as an open putaway task, like a workflow would. */
    const claim = (locationId: string, skuId: string, quantity: number, source?: { balanceId: string; lotId: string }) =>
      run(async (ctx) => {
        if (source) await assertSourceClaimable(ctx, { balanceId: source.balanceId, quantity });
        await assertPlacement(ctx, { locationId, skuId, quantity, mode: 'NEW_CLAIM' });
        return insertTask(ctx, {
          type: 'PUTAWAY',
          skuId,
          lotId: source?.lotId ?? null,
          sourceBalanceId: source?.balanceId ?? null,
          destinationLocationId: locationId,
          planned: quantity,
        });
      });
    const loadOf = async (locationId: string) => locationSchema.parse((await api.get(`/locations/${locationId}`)).body).load;

    it('AT-04: blocked, inactive, incompatible and mixed destinations are rejected with no mutation', async () => {
      const milk = await api.sku('MILK', { requiredCapabilities: ['CHILLED'] });
      const beans = await api.sku('BEANS');
      const blocked = await api.location(zone.id, 'BLK', { capabilities: ['CHILLED'], blocked: true });
      const inactive = await api.location(zone.id, 'OFF', { capabilities: ['CHILLED'] });
      const off = await api.put(`/locations/${inactive.id}`, {
        type: inactive.type,
        active: false,
        blocked: false,
        capabilities: inactive.capabilities,
        unitCapacity: null,
        maxWeightG: null,
        spatial: inactive.spatial,
        expectedVersion: inactive.version,
      });
      expect(off.status).toBe(200);
      const chilled = await api.location(zone.id, 'CHL', { capabilities: ['CHILLED', 'FROZEN'] });
      const staging = await api.location(zone.id, 'STG', { type: 'STAGING' });
      const unknown = await api.location(zone.id, 'S-UNK');
      await place(rice.id, s1.id, 10);
      await place(rice.id, staging.id, 10);
      await claim(s2.id, rice.id, 5);
      await openException({ locationId: unknown.id, unidentified: 3 });

      const before = await historyCounts();
      const cases: [string, string, string][] = [
        [blocked.id, milk.id, 'LOCATION_UNAVAILABLE'],
        [inactive.id, milk.id, 'LOCATION_UNAVAILABLE'],
        [s1.id, milk.id, 'INCOMPATIBLE_LOCATION'],
        [s1.id, beans.id, 'MIXED_SKU'], // storage holds RICE
        [s2.id, beans.id, 'MIXED_SKU'], // storage expects RICE (pending claim)
        [unknown.id, rice.id, 'MIXED_SKU'], // unidentified goods count as another SKU
        [randomUUID(), rice.id, 'NOT_FOUND'],
      ];
      for (const [locationId, skuId, code] of cases) {
        expect((await rejection(claim(locationId, skuId, 1))).code, `${locationId} ${code}`).toBe(code);
      }
      expect(await historyCounts()).toEqual(before);

      // Compatible destinations accept: superset capabilities, same SKU, mixed SKUs outside STORAGE.
      await claim(chilled.id, milk.id, 1);
      await claim(s1.id, rice.id, 1);
      await claim(s2.id, rice.id, 1);
      await claim(staging.id, beans.id, 1);
      await expectInventoryInvariants(owner);
    });

    it('unit capacity counts physical, unidentified and pending incoming units', async () => {
      const capped = await api.location(zone.id, 'C-1', { unitCapacity: 100 });
      const dock = await api.location(zone.id, 'STG', { type: 'STAGING', unitCapacity: 10 });
      await place(rice.id, capped.id, 60);
      await claim(capped.id, rice.id, 30);
      expect(await rejection(claim(capped.id, rice.id, 11))).toMatchObject({
        status: 409,
        code: 'CAPACITY_EXCEEDED',
        details: { unitCapacity: 100, effectiveUnits: 90, requested: 11 },
      });
      await claim(capped.id, rice.id, 10);
      expect(await loadOf(capped.id)).toMatchObject({ physicalUnits: 60, pendingIncomingUnits: 40, effectiveUnits: 100 });

      await openException({ locationId: dock.id, unidentified: 5 });
      expect((await rejection(claim(dock.id, rice.id, 6))).code).toBe('CAPACITY_EXCEEDED');
      await expectInventoryInvariants(owner);
    });

    it('AT-23: 100 kg limit, 60 kg stored, 30 kg pending rejects 20 kg; concurrent claims cannot exceed it; confirm and cancel update the claim', async () => {
      const bay = await api.location(zone.id, 'W-1', { maxWeightG: 100_000, unitCapacity: 1_000 });
      await place(rice.id, bay.id, 60);
      const inbound = await place(rice.id, rcv.id, 30);
      const putawayTask = await claim(bay.id, rice.id, 30, inbound);

      expect(await rejection(claim(bay.id, rice.id, 20))).toMatchObject({
        status: 409,
        code: 'WEIGHT_EXCEEDED',
        details: { maxWeightG: 100_000, effectiveWeightG: 90_000, requestedWeightG: 20_000 },
      });

      // Two simultaneous 10 kg claims: only one fits.
      const results = await race([() => claim(bay.id, rice.id, 10), () => claim(bay.id, rice.id, 10)]);
      expect(outcomes(results)).toEqual(['OK', 'WEIGHT_EXCEEDED']);
      const winner = (results.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<string>).value;
      expect(await loadOf(bay.id)).toMatchObject({ physicalWeightG: 60_000, pendingIncomingWeightG: 40_000, effectiveWeightG: 100_000 });

      // Confirming the putaway converts its own claim into stock: a full location accepts it.
      await run(async (ctx) => {
        await assertPlacement(ctx, { locationId: bay.id, skuId: rice.id, quantity: 30, mode: 'CONFIRM' });
        await moveStock(ctx, {
          type: 'PUTAWAY',
          fromBalanceId: inbound.balanceId,
          to: { locationId: bay.id, condition: 'ACCEPTED', commitmentId: null },
          quantity: 30,
          taskId: putawayTask,
        });
        await ctx.manager.query(
          `UPDATE wms.tasks SET status = 'COMPLETED', confirmed = planned, started_at = $2, assignee_user_id = $3, version = version + 1
            WHERE id = $1`,
          [putawayTask, ctx.now, ctx.actor.userId],
        );
      });
      expect(await loadOf(bay.id)).toMatchObject({ physicalWeightG: 90_000, pendingIncomingWeightG: 10_000, effectiveWeightG: 100_000 });
      expect((await rejection(claim(bay.id, rice.id, 1))).code).toBe('WEIGHT_EXCEEDED');

      // Cancelling the other claim releases its pending weight.
      await run((ctx) => ctx.manager.query(`UPDATE wms.tasks SET status = 'CANCELLED', version = version + 1 WHERE id = $1`, [winner]));
      await claim(bay.id, rice.id, 10);
      expect(await loadOf(bay.id)).toMatchObject({ physicalUnits: 90, pendingIncomingUnits: 10, effectiveWeightG: 100_000 });
      await expectInventoryInvariants(owner);
    });

    it('fails closed when a relevant unit weight is unknown under a weight limit', async () => {
      const beans = await api.sku('BEANS', { unitWeightG: null });
      const limited = await api.location(zone.id, 'W-1', { maxWeightG: 1_000_000 });
      const mixed = await api.location(zone.id, 'STG', { type: 'STAGING', maxWeightG: 1_000_000 });
      const dock = await api.location(zone.id, 'DOCK', { type: 'STAGING', maxWeightG: 1_000_000 });
      expect((await rejection(claim(limited.id, beans.id, 1))).code).toBe('WEIGHT_UNKNOWN');
      await place(beans.id, mixed.id, 1);
      expect((await rejection(claim(mixed.id, rice.id, 1))).code).toBe('WEIGHT_UNKNOWN');
      await openException({ locationId: dock.id, unidentified: 1 });
      expect((await rejection(claim(dock.id, rice.id, 1))).code).toBe('WEIGHT_UNKNOWN');
      // Without a weight limit, unknown weight is not a reason to reject.
      await claim(s1.id, beans.id, 1);
    });
  });

  // ---------------------------------------------------------------- concurrency
  describe('concurrent mutations on the warehouse lock (NFR-002)', () => {
    it('two commitments for the same stock cannot overcommit it', async () => {
      const { balanceId } = await place(rice.id, s1.id, 100);
      const results = await race([() => commit(balanceId, 60), () => commit(balanceId, 60)]);
      expect(outcomes(results)).toEqual(['INSUFFICIENT_STOCK', 'OK']);
      expect((await summaryOf(rice.id)).reserved).toBe(60);
      await expectInventoryInvariants(owner);
    });

    it('two withdrawals from one balance cannot take more than it holds', async () => {
      const { balanceId } = await place(rice.id, s1.id, 100);
      const take = () => run((ctx) => removeStock(ctx, { type: 'ADJUSTMENT_LOSS', fromBalanceId: balanceId, quantity: 60 }));
      expect(outcomes(await race([take, take]))).toEqual(['INSUFFICIENT_STOCK', 'OK']);
      expect(await quantityOf(balanceId)).toBe(40);
      await expectInventoryInvariants(owner);
    });

    it('two claims into one location cannot exceed its unit capacity', async () => {
      const capped = await api.location(zone.id, 'C-1', { unitCapacity: 100 });
      const take = () =>
        run(async (ctx) => {
          await assertPlacement(ctx, { locationId: capped.id, skuId: rice.id, quantity: 60, mode: 'NEW_CLAIM' });
          return insertTask(ctx, { type: 'PUTAWAY', skuId: rice.id, destinationLocationId: capped.id, planned: 60 });
        });
      expect(outcomes(await race([take, take]))).toEqual(['CAPACITY_EXCEEDED', 'OK']);
      expect(await count('tasks')).toBe(1);
      await expectInventoryInvariants(owner);
    });
  });

  // ---------------------------------------------------------------- unidentified custody
  describe('unidentified custody (BP-14, clarification A, D-035)', () => {
    it('a manager converts unknown goods atomically into restricted stock that keeps the original arrival time', async () => {
      // Microsecond arrival time: the identified layer must keep it exactly (beyond JS Date precision).
      const arrivalAt = '2026-12-10T08:00:00.123456Z';
      const exceptionId = await openException({ locationId: rcv.id, unidentified: 5, arrivalAt });
      const identify = (quantity: number, actor: Actor = manager) =>
        runTestCommand(runner, fixtures.warehouseId, actor, (ctx) =>
          identifyUnidentified(ctx, { exceptionId, skuId: rice.id, batchCode: null, expiryDate: null, quantity }),
        );

      const before = await historyCounts();
      expect(await rejection(identify(1, worker))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
      expect(await rejection(identify(6))).toMatchObject({ status: 409, code: 'INSUFFICIENT_STOCK', details: { remaining: 5 } });
      expect(await historyCounts()).toEqual(before);

      const result = (await identify(3)).body.result as { lot: { id: string; origin: string }; balance: { id: string }; remaining: number };
      expect(result).toMatchObject({ lot: { origin: 'IDENTIFICATION' }, remaining: 2 });
      const [lot] = await owner.query<{ kept: boolean; provenance_exception_id: string }[]>(
        `SELECT lt.received_at = e.arrival_at AS kept, lt.provenance_exception_id
           FROM wms.lots lt JOIN wms.exceptions e ON e.id = lt.provenance_exception_id WHERE lt.id = $1`,
        [result.lot.id],
      );
      expect(lot).toEqual({ kept: true, provenance_exception_id: exceptionId });
      const [balance] = await owner.query<Record<string, unknown>[]>(
        `SELECT location_id, condition, commitment_id, quantity FROM wms.inventory_balances WHERE id = $1`,
        [result.balance.id],
      );
      expect(balance).toEqual({ location_id: rcv.id, condition: 'RESTRICTED', commitment_id: null, quantity: 3 });
      const [audit] = await owner.query<{ action: string; entity_id: string }[]>(
        `SELECT action, entity_id FROM wms.audit_events WHERE entity_type = 'exception'`,
      );
      expect(audit).toEqual({ action: 'exception.identify', entity_id: exceptionId });

      const summary = inventorySummarySchema.parse((await api.get('/inventory/summary')).body);
      expect(summary.unidentified).toEqual({ units: 2, exceptions: 1 });
      expect(summary.skus.find((s) => s.skuId === rice.id)).toMatchObject({ physical: 3, byCondition: { RESTRICTED: 3 }, eligible: 0 });
      await expectInventoryInvariants(owner);

      // The database keeps the provenance when the primitive is bypassed: identified goods enter
      // restricted custody of their own layer, which keeps the arrival time; a receipt cannot use it.
      const bypass = (to: { lotId: string; condition: 'ACCEPTED' | 'RESTRICTED' }, type: 'IDENTIFICATION' | 'RECEIPT') =>
        run((ctx) =>
          addStock(ctx, { type, to: { locationId: rcv.id, commitmentId: null, ...to }, quantity: 1, exceptionId: type === 'IDENTIFICATION' ? exceptionId : null }),
        );
      expect((await rejection(bypass({ lotId: result.lot.id, condition: 'ACCEPTED' }, 'IDENTIFICATION'))).code).toBe(SQL.CHECK_VIOLATION);
      expect((await rejection(bypass({ lotId: result.lot.id, condition: 'RESTRICTED' }, 'RECEIPT'))).code).toBe(SQL.CHECK_VIOLATION);
      const receiptLot = await place(rice.id, s1.id, 1);
      expect((await rejection(bypass({ lotId: receiptLot.lotId, condition: 'RESTRICTED' }, 'IDENTIFICATION'))).code).toBe(SQL.CHECK_VIOLATION);
      const lotAt = (receivedAt: string) =>
        owner.query(
          `INSERT INTO wms.lots (warehouse_id, sku_id, origin, received_at, provenance_exception_id, operation_id, created_at)
           VALUES ($1, $2, 'IDENTIFICATION', $3::timestamptz, $4, gen_random_uuid(), now())`,
          [fixtures.warehouseId, rice.id, receivedAt, exceptionId],
        );
      expect((await rejection(lotAt('2026-12-10T08:00:00.123Z'))).code).toBe(SQL.CHECK_VIOLATION);
      expect((await rejection(lotAt(NOW))).code).toBe(SQL.CHECK_VIOLATION);

      // The rest cannot be dropped, and a counter that disagrees with the ledger is caught.
      const resolve = await rejection(
        runtime.query(`UPDATE wms.exceptions SET status = 'RESOLVED', resolved_at = now(), resolved_by_user_id = $2 WHERE id = $1`, [
          exceptionId,
          manager.userId,
        ]),
      );
      expect(resolve.code).toBe(SQL.CHECK_VIOLATION);
      await expectInventoryInvariants(owner);
      await owner.query(`UPDATE wms.exceptions SET unidentified_identified = 4 WHERE id = $1`, [exceptionId]);
      expect((await inventoryViolations(owner)).map((v) => v.name)).toEqual([
        'unidentified custody: identified counter equals IDENTIFICATION movements',
      ]);
    });
  });

  // ---------------------------------------------------------------- D-035 policies
  describe('owner policies (D-035)', () => {
    it('blocked locations stop new putaway and new allocation; their stock and commitments stay accountable', async () => {
      const stored = await place(rice.id, s1.id, 50);
      const commitment = await commit(stored.balanceId, 20);
      const other = await place(rice.id, s2.id, 10);
      const blocked = await api.put(`/locations/${s1.id}`, {
        type: s1.type,
        active: true,
        blocked: true,
        capabilities: s1.capabilities,
        unitCapacity: null,
        maxWeightG: null,
        spatial: s1.spatial,
        expectedVersion: s1.version,
      });
      expect(blocked.status).toBe(200);

      expect(await rejection(commit(stored.balanceId, 1))).toMatchObject({
        status: 409,
        code: 'INELIGIBLE_STOCK',
        details: { reasons: ['LOCATION_BLOCKED'] },
      });
      expect(await rejection(run((ctx) => assertPlacement(ctx, { locationId: s1.id, skuId: rice.id, quantity: 1, mode: 'NEW_CLAIM' })))).toMatchObject({
        code: 'LOCATION_UNAVAILABLE',
      });
      const eligible = await run((ctx) => eligibleStock(ctx.manager, ctx.warehouse.id, rice.id, ctx.businessDate));
      expect(eligible.map((b) => b.id)).toEqual([other.balanceId]);
      expect(await commitmentOf(commitment.id)).toEqual({ q: 20, s: 20, f: 0, d: 0, h: 0, r: 0 });
      expect(await summaryOf(rice.id)).toMatchObject({ physical: 60, eligible: 10, reserved: 20, reservedIneligible: 20, available: 10 });
      await expectInventoryInvariants(owner);
    });

    it('unknown-age adjustment layers: distinct provenance, actual discovery time, no invented age, sorted after known-age layers', async () => {
      const gain = (discoveredAt: string, receivedAt: string | null, quantity = 5) =>
        run(async (ctx) => {
          const lot = await createAdjustmentLayer(ctx, {
            skuId: rice.id,
            batchCode: null,
            expiryDate: null,
            receivedAt: receivedAt ? new Date(receivedAt) : null,
            discoveredAt: new Date(discoveredAt),
          });
          const { balance } = await addStock(ctx, {
            type: 'ADJUSTMENT_GAIN',
            to: { locationId: s1.id, lotId: lot.id, condition: 'ACCEPTED', commitmentId: null },
            quantity,
          });
          return { lotId: lot.id, balanceId: balance.id };
        });
      const late = await gain('2026-12-14T10:00:00.000Z', null);
      const early = await gain('2026-12-13T10:00:00.000Z', null);
      const verified = await gain('2026-12-14T09:00:00.000Z', '2026-12-05T00:00:00.000Z');
      const newer = await place(rice.id, s1.id, 5, { receivedAt: new Date('2026-12-10T00:00:00.000Z') });
      const older = await place(rice.id, s1.id, 5, { receivedAt: new Date('2026-12-01T00:00:00.000Z') });

      const order = await run((ctx) => eligibleStock(ctx.manager, ctx.warehouse.id, rice.id, ctx.businessDate));
      expect(order.map((b) => b.id)).toEqual([older, verified, newer, early, late].map((x) => x.balanceId));

      const lots = lotListSchema.parse((await api.get(`/lots?skuId=${rice.id}`)).body);
      expect(lots.items.find((l) => l.id === late.lotId)).toMatchObject({
        origin: 'ADJUSTMENT',
        receivedAt: null,
        discoveredAt: '2026-12-14T10:00:00.000Z',
      });
      expect(lots.items.find((l) => l.id === older.lotId)).toMatchObject({ origin: 'RECEIPT', discoveredAt: null });
      const balances = balanceListSchema.parse((await api.get(`/inventory/balances?lotId=${late.lotId}`)).body);
      expect(balances.items).toEqual([expect.objectContaining({ receivedAt: null, eligible: true })]);

      // Discovery is an actual past time, not before a verified receipt.
      const invalid = (discoveredAt: string, receivedAt: string | null) =>
        rejection(
          run((ctx) =>
            createAdjustmentLayer(ctx, {
              skuId: rice.id,
              batchCode: null,
              expiryDate: null,
              receivedAt: receivedAt ? new Date(receivedAt) : null,
              discoveredAt: new Date(discoveredAt),
            }),
          ),
        );
      expect(await invalid('2026-12-15T06:00:01.000Z', null)).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
      expect(await invalid('2026-12-14T00:00:00.000Z', '2026-12-14T00:00:01.000Z')).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });

      // Provenance stays distinct in the database: a receipt cannot add to an adjustment layer, only
      // an adjustment layer may lack a receipt age, and it must carry its discovery time.
      expect(
        (await rejection(run((ctx) => addStock(ctx, { type: 'RECEIPT', to: { locationId: s1.id, lotId: late.lotId, condition: 'ACCEPTED', commitmentId: null }, quantity: 1 }))))
          .code,
      ).toBe(SQL.CHECK_VIOLATION);
      const rawLot = (origin: string, receivedAt: string | null, discoveredAt: string | null) =>
        owner.query(
          `INSERT INTO wms.lots (warehouse_id, sku_id, origin, received_at, discovered_at, operation_id, created_at)
           VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, gen_random_uuid(), now())`,
          [fixtures.warehouseId, rice.id, origin, receivedAt, discoveredAt],
        );
      expect((await rejection(rawLot('RECEIPT', null, null))).code).toBe(SQL.CHECK_VIOLATION);
      expect((await rejection(rawLot('ADJUSTMENT', null, null))).code).toBe(SQL.CHECK_VIOLATION);
      expect((await rejection(rawLot('RECEIPT', NOW, NOW))).code).toBe(SQL.CHECK_VIOLATION);
      expect((await rejection(rawLot('ADJUSTMENT', NOW, '2026-12-14T00:00:00.000Z'))).code).toBe(SQL.CHECK_VIOLATION);
      await expectInventoryInvariants(owner);
    });

    it('expiry-controlled goods without verified metadata stay restricted; with it, unknown age sorts last within FEFO', async () => {
      const milk = await api.sku('MILK', { batchTracked: true, expiryTracked: true });
      const bolt = await api.sku('BOLT', { batchTracked: true });
      const receipt = await place(milk.id, s1.id, 5, { batchCode: 'B1', expiryDate: '2027-01-10', receivedAt: new Date('2026-12-01T00:00:00.000Z') });
      const later = await place(milk.id, s1.id, 5, { batchCode: 'B2', expiryDate: '2027-02-01', receivedAt: new Date('2026-12-01T00:00:00.000Z') });
      const adjust = (skuId: string, batchCode: string | null, expiryDate: string | null) =>
        run(async (ctx) => {
          const lot = await createAdjustmentLayer(ctx, { skuId, batchCode, expiryDate, receivedAt: null, discoveredAt: ctx.now });
          const { balance } = await addStock(ctx, {
            type: 'ADJUSTMENT_GAIN',
            to: { locationId: s1.id, lotId: lot.id, condition: 'ACCEPTED', commitmentId: null },
            quantity: 5,
          });
          return { lotId: lot.id, balanceId: balance.id };
        });

      // Unverified expiry (batch B1 known, its expiry not verified): recorded, never eligible.
      const unverified = await adjust(milk.id, 'B1', null);
      expect(await rejection(commit(unverified.balanceId, 1))).toMatchObject({
        code: 'INELIGIBLE_STOCK',
        details: { reasons: ['MISSING_METADATA'] },
      });
      // Verified expiry, unknown receipt age: eligible, after the known-age layer of the same expiry.
      const verified = await adjust(milk.id, 'B1', '2027-01-10');
      const order = await run((ctx) => eligibleStock(ctx.manager, ctx.warehouse.id, milk.id, ctx.businessDate));
      expect(order.map((b) => b.id)).toEqual([receipt.balanceId, verified.balanceId, later.balanceId]);
      expect(await summaryOf(milk.id)).toMatchObject({ physical: 20, eligible: 15 });

      // The exception covers expiry-controlled goods only, and only adjustment layers.
      expect(await rejection(adjust(bolt.id, null, null))).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
      expect(await rejection(adjust(milk.id, 'B1', '2027-03-01'))).toMatchObject({ status: 409, code: 'TRACKING_CONFLICT' });
      const rawLot = (origin: string, skuId: string) =>
        owner.query(
          `INSERT INTO wms.lots (warehouse_id, sku_id, origin, received_at, discovered_at, operation_id, created_at)
           VALUES ($1, $2, $3, now(), CASE WHEN $3 = 'ADJUSTMENT' THEN now() END, gen_random_uuid(), now())`,
          [fixtures.warehouseId, skuId, origin],
        );
      expect((await rejection(rawLot('ADJUSTMENT', bolt.id))).code).toBe(SQL.CHECK_VIOLATION);
      expect((await rejection(rawLot('RECEIPT', milk.id))).code).toBe(SQL.CHECK_VIOLATION);
      await expectInventoryInvariants(owner);
    });
  });

  // ---------------------------------------------------------------- read models
  describe('read models (FR-005)', () => {
    it('summarize physical, restricted, eligible, reserved, available, custody, frozen and unidentified stock', async () => {
      const quarantine = await api.location(zone.id, 'QUAR', { type: 'QUARANTINE' });
      const stored = await place(rice.id, s1.id, 50);
      await place(rice.id, rcv.id, 10, { condition: 'PENDING_QC' });
      await place(rice.id, quarantine.id, 5, { condition: 'DAMAGED' });
      const doubtful = await place(rice.id, s2.id, 20);
      await openException({ balanceId: doubtful.balanceId });
      await openException({ locationId: rcv.id, unidentified: 7 });
      const commitment = await commit(stored.balanceId, 15);
      const custody: BalanceRecord = await run(async (ctx) => {
        const { destination } = await moveStock(ctx, {
          type: 'PICK',
          fromBalanceId: stored.balanceId,
          to: { locationId: pack.id, condition: 'ACCEPTED', commitmentId: commitment.id },
          quantity: 5,
        });
        await shiftCommitment(ctx, { commitmentId: commitment.id, from: 'S', to: 'F', quantity: 5 });
        return destination;
      });

      const summary = inventorySummarySchema.parse((await api.get('/inventory/summary')).body);
      expect(summary.businessDate).toBe('2026-12-15');
      expect(summary.unidentified).toEqual({ units: 7, exceptions: 1 });
      expect(summary.skus).toEqual([
        {
          skuId: rice.id,
          skuCode: 'RICE',
          skuName: 'SKU RICE',
          expiryTracked: false,
          physical: 85,
          byCondition: { PENDING_QC: 10, ACCEPTED: 70, QC_HOLD: 0, REJECTED: 0, DAMAGED: 5, RESTRICTED: 0 },
          restricted: 5,
          eligible: 45,
          reserved: 10,
          reservedIneligible: 0,
          available: 35,
          fulfilmentCustody: 5,
          fulfilmentCustodyExpired: 0,
          deficit: 0,
          expired: 0,
          frozen: 20,
        },
      ]);
      const balances = balanceListSchema.parse((await api.get(`/inventory/balances?locationId=${pack.id}`)).body);
      expect(balances.items).toEqual([
        expect.objectContaining({
          id: custody.id,
          commitmentId: commitment.id,
          quantity: 5,
          eligible: false,
          ineligibleReasons: ['NOT_STORAGE', 'COMMITTED_CUSTODY'],
        }),
      ]);
      const damaged = balanceListSchema.parse((await api.get('/inventory/balances?condition=DAMAGED')).body);
      expect(damaged.items.map((b) => b.locationCode)).toEqual(['QUAR']);
      await expectInventoryInvariants(owner);
    });

    it('are manager-only, scoped to the warehouse, validated and write nothing', async () => {
      await place(rice.id, s1.id, 10);
      const paths = ['/inventory/summary', '/inventory/balances', '/inventory/movements', '/lots'];
      const base = `/api/v1/warehouses/${fixtures.warehouseId}`;
      const before = await historyCounts();
      for (const path of paths) {
        expect((await api.get(path)).status, path).toBe(200);
        expect((await catalogApi(app, fixtures.warehouseId, worker.token).get(path)).status, `worker ${path}`).toBe(403);
        expect((await catalogApi(app, fixtures.warehouseId, otherManager.token).get(path)).status, `other ${path}`).toBe(403);
        expect((await request(app).get(`${base}${path}`)).status, `anonymous ${path}`).toBe(401);
      }
      expect((await api.get('/inventory/balances?limit=201')).status).toBe(400);
      expect((await api.get('/inventory/balances?skuId=nope')).status).toBe(400);
      expect((await api.get('/inventory/movements?type=TELEPORT')).status).toBe(400);
      expect((await request(app).get(`/api/v1/warehouses/${randomUUID()}/inventory/summary`).set('Cookie', cookieHeader(manager.token))).status).toBe(
        403,
      );
      // GETs record nothing.
      expect(await historyCounts()).toEqual(before);
      // The other warehouse sees none of DEMO's stock.
      const otherSummary = inventorySummarySchema.parse((await catalogApi(app, fixtures.otherWarehouseId, otherManager.token).get('/inventory/summary')).body);
      expect(otherSummary.skus).toEqual([]);
    });

    it('read in one read-only REPEATABLE READ snapshot', async () => {
      const [isolation, readOnly] = await readSnapshot(runtime, async (db) => [
        (await db.query<{ transaction_isolation: string }[]>('SHOW transaction_isolation'))[0]!.transaction_isolation,
        (await db.query<{ transaction_read_only: string }[]>('SHOW transaction_read_only'))[0]!.transaction_read_only,
      ]);
      expect([isolation, readOnly]).toEqual(['repeatable read', 'on']);
      expect(
        (await rejection(readSnapshot(runtime, (db) => db.query(`UPDATE wms.zones SET name = 'X'`)))).code,
      ).toBe(SQL.READ_ONLY_TRANSACTION);

      // A movement committed during the read is invisible to the rest of that read.
      const counts = await readSnapshot(runtime, async (db) => {
        const movements = async () => (await db.query<{ n: number }[]>('SELECT count(*)::int AS n FROM wms.inventory_movements'))[0]!.n;
        const first = await movements();
        await place(rice.id, s1.id, 5);
        return [first, await movements()];
      });
      expect(counts).toEqual([0, 0]);
      expect(await count('inventory_movements')).toBe(1);
    });
  });

  it('the oracle detects stock changed outside the ledger', async () => {
    await place(rice.id, s1.id, 10);
    await expectInventoryInvariants(owner);
    await owner.query(`UPDATE wms.inventory_balances SET quantity = quantity + 1`);
    expect((await inventoryViolations(owner)).map((v) => v.name)).toEqual(['ledger projection equals every balance']);
  });
});
