import type {
  ExternalInMovement,
  ExternalOutMovement,
  InternalMovement,
  LotOrigin,
  MovementType,
  StockCondition,
} from '@wms/contracts';
import { EXTERNAL_IN_MOVEMENTS, EXTERNAL_OUT_MOVEMENTS, INTERNAL_MOVEMENTS } from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import { findLocation, findSku } from '../catalog/catalog.repository.js';
import type { CommandContext } from '../operations/run-command.js';

/**
 * Receipt layers and the movement ledger (D-019; ARCHITECTURE §2). The only way to change a
 * physical quantity is to record a movement: the database applies it to the balances in the same
 * statement (`apply_inventory_movement`) and keeps the movement as append-only history linked to
 * the command's operation (actor, time, reason). Every function here runs inside a command
 * (warehouse lock held) and writes only through `ctx.manager`.
 */
export type InventoryContext = Pick<CommandContext, 'manager' | 'warehouse' | 'operationId' | 'now' | 'businessDate'>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------- receipt layers

export interface LotRecord {
  id: string;
  skuId: string;
  origin: LotOrigin;
  batchCode: string | null;
  expiryDate: string | null;
  /** Null only for an ADJUSTMENT layer of unknown receipt age (D-035). */
  receivedAt: Date | null;
  discoveredAt: Date | null;
}

type Sku = NonNullable<Awaited<ReturnType<typeof findSku>>>;

interface LayerInput {
  origin: LotOrigin;
  batchCode: string | null;
  expiryDate: string | null;
  receivedAt: Date | null;
  discoveredAt: Date | null;
  inboundLineId: string | null;
  provenanceExceptionId: string | null;
}

/**
 * Inserts one immutable layer; layers are never merged (D-019). Tracking metadata must match the
 * SKU (BP-11, 400); only an ADJUSTMENT layer of an expiry-controlled SKU may lack it, and it then
 * stays ineligible (MISSING_METADATA, D-035). A batch whose known expiry differs from an existing
 * layer's is 409 TRACKING_CONFLICT. The database repeats each rule (`check_lot_tracking`).
 */
async function insertLayer(ctx: InventoryContext, sku: Sku, layer: LayerInput): Promise<LotRecord> {
  const { batchCode, expiryDate } = layer;
  const missingAllowed = layer.origin === 'ADJUSTMENT' && sku.expiryTracked;
  const problems: { path: string; message: string }[] = [];
  if (sku.batchTracked && batchCode === null && !missingAllowed) problems.push({ path: 'batchCode', message: `SKU ${sku.code} requires a batch.` });
  if (!sku.batchTracked && batchCode !== null) problems.push({ path: 'batchCode', message: `SKU ${sku.code} is not batch-tracked.` });
  if (sku.expiryTracked && expiryDate === null && !missingAllowed) problems.push({ path: 'expiryDate', message: `SKU ${sku.code} requires an expiry date.` });
  if (!sku.expiryTracked && expiryDate !== null) problems.push({ path: 'expiryDate', message: `SKU ${sku.code} is not expiry-tracked.` });
  if (expiryDate !== null && !ISO_DATE.test(expiryDate)) problems.push({ path: 'expiryDate', message: 'Expected YYYY-MM-DD.' });
  if (problems.length > 0) throw new AppError(400, 'VALIDATION_FAILED', 'Tracking metadata does not match the SKU.', problems);

  if (batchCode !== null && expiryDate !== null) {
    const [conflict] = await ctx.manager.query<{ expiry_date: string }[]>(
      `SELECT expiry_date FROM wms.lots
        WHERE warehouse_id = $1 AND sku_id = $2 AND batch_code = $3 AND expiry_date <> $4::date
        LIMIT 1`,
      [ctx.warehouse.id, sku.id, batchCode, expiryDate],
    );
    if (conflict) {
      throw new AppError(409, 'TRACKING_CONFLICT', `Batch ${batchCode} of ${sku.code} already has expiry ${conflict.expiry_date}.`, {
        batchCode,
        existingExpiryDate: conflict.expiry_date,
      });
    }
  }

  // An identified layer copies its exception's arrival time inside the database, at full precision
  // (a JS Date keeps only milliseconds); `check_lot_tracking` requires the two to be equal.
  const [row] = await ctx.manager.query<{ id: string }[]>(
    `INSERT INTO wms.lots (warehouse_id, sku_id, origin, batch_code, expiry_date, received_at, discovered_at,
                           inbound_line_id, provenance_exception_id, operation_id, created_at)
     VALUES ($1, $2, $3, $4, $5,
             coalesce((SELECT e.arrival_at FROM wms.exceptions e WHERE e.id = $9 AND e.warehouse_id = $1), $6::timestamptz),
             $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      ctx.warehouse.id,
      sku.id,
      layer.origin,
      batchCode,
      expiryDate,
      layer.receivedAt,
      layer.discoveredAt,
      layer.inboundLineId,
      layer.provenanceExceptionId,
      ctx.operationId,
      ctx.now,
    ],
  );
  if (!row) throw new Error('Lot insert returned no row.');
  return { id: row.id, skuId: sku.id, origin: layer.origin, batchCode, expiryDate, receivedAt: layer.receivedAt, discoveredAt: layer.discoveredAt };
}

async function requireSku(ctx: InventoryContext, skuId: string): Promise<Sku> {
  const sku = await findSku(ctx.manager, ctx.warehouse.id, skuId);
  if (!sku) throw new AppError(404, 'NOT_FOUND', 'SKU not found.');
  return sku;
}

const notFuture = (ctx: InventoryContext, at: Date, what: string): void => {
  if (at.getTime() > ctx.now.getTime()) throw new AppError(400, 'VALIDATION_FAILED', `${what} cannot be in the future.`);
};

export interface ReceiptLayerInput {
  skuId: string;
  /** Required for batch-tracked SKUs and absent otherwise (BP-11). Upper-case. */
  batchCode: string | null;
  /** `YYYY-MM-DD`; required for expiry-tracked SKUs and absent otherwise (BP-11). */
  expiryDate: string | null;
  /** When the goods physically arrived; defaults to the command time. Never in the future. */
  receivedAt?: Date;
  inboundLineId?: string | null;
}

/** A RECEIPT layer: one per actual receipt event, SKU, batch and expiry (D-019). */
export async function createReceiptLayer(ctx: InventoryContext, input: ReceiptLayerInput): Promise<LotRecord> {
  const sku = await requireSku(ctx, input.skuId);
  const receivedAt = input.receivedAt ?? ctx.now;
  notFuture(ctx, receivedAt, 'Receipt time');
  return insertLayer(ctx, sku, {
    origin: 'RECEIPT',
    batchCode: input.batchCode,
    expiryDate: input.expiryDate,
    receivedAt,
    discoveredAt: null,
    inboundLineId: input.inboundLineId ?? null,
    provenanceExceptionId: null,
  });
}

export interface AdjustmentLayerInput {
  skuId: string;
  /** As BP-11 requires, except that an expiry-controlled SKU may omit unverified metadata (D-035). */
  batchCode: string | null;
  expiryDate: string | null;
  /** The verified original receipt time, or null when it is unknown. Never invented (D-035). */
  receivedAt: Date | null;
  /** When the goods were actually found. Not in the future, and not before `receivedAt`. */
  discoveredAt: Date;
}

/**
 * An ADJUSTMENT layer for an authorized positive adjustment (D-035): distinct provenance, actual
 * discovery time, receipt age only if verified. Unknown-age layers sort after known-age layers.
 * An expiry-controlled SKU recorded without its mandatory metadata stays ineligible
 * (MISSING_METADATA). Stock enters it only through ADJUSTMENT_GAIN.
 */
export async function createAdjustmentLayer(ctx: InventoryContext, input: AdjustmentLayerInput): Promise<LotRecord> {
  const sku = await requireSku(ctx, input.skuId);
  notFuture(ctx, input.discoveredAt, 'Discovery time');
  if (input.receivedAt && input.receivedAt.getTime() > input.discoveredAt.getTime()) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Receipt time cannot be after the discovery time.');
  }
  return insertLayer(ctx, sku, {
    origin: 'ADJUSTMENT',
    batchCode: input.batchCode,
    expiryDate: input.expiryDate,
    receivedAt: input.receivedAt,
    discoveredAt: input.discoveredAt,
    inboundLineId: null,
    provenanceExceptionId: null,
  });
}

// ---------------------------------------------------------------- balances

/** The immutable identity of a balance: where, which layer, in what condition, for which commitment. */
export interface BalanceIdentity {
  locationId: string;
  lotId: string;
  condition: StockCondition;
  /** Set only for fulfilment custody of that commitment (F). */
  commitmentId: string | null;
}

export interface BalanceRecord extends BalanceIdentity {
  id: string;
  quantity: number;
  version: number;
}

interface BalanceRow {
  id: string;
  location_id: string;
  lot_id: string;
  condition: StockCondition;
  commitment_id: string | null;
  quantity: number;
  version: number;
}

const toBalanceRecord = (row: BalanceRow): BalanceRecord => ({
  id: row.id,
  locationId: row.location_id,
  lotId: row.lot_id,
  condition: row.condition,
  commitmentId: row.commitment_id,
  quantity: row.quantity,
  version: row.version,
});

const BALANCE_COLUMNS = 'id, location_id, lot_id, condition, commitment_id, quantity, version';

export async function findBalance(ctx: InventoryContext, balanceId: string): Promise<BalanceRecord | undefined> {
  const [row] = await ctx.manager.query<BalanceRow[]>(
    `SELECT ${BALANCE_COLUMNS} FROM wms.inventory_balances WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, balanceId],
  );
  return row ? toBalanceRecord(row) : undefined;
}

/**
 * The balance with this identity, created at zero if it does not exist yet. Identity is unique
 * with NULLS NOT DISTINCT, so "no commitment" is one balance, not many.
 */
export async function ensureBalance(ctx: InventoryContext, identity: BalanceIdentity): Promise<BalanceRecord> {
  const location = await findLocation(ctx.manager, ctx.warehouse.id, identity.locationId);
  if (!location) throw new AppError(404, 'NOT_FOUND', 'Location not found.');
  const [lot] = await ctx.manager.query<{ id: string }[]>(`SELECT id FROM wms.lots WHERE warehouse_id = $1 AND id = $2`, [
    ctx.warehouse.id,
    identity.lotId,
  ]);
  if (!lot) throw new AppError(404, 'NOT_FOUND', 'Receipt layer not found.');

  await ctx.manager.query(
    `INSERT INTO wms.inventory_balances (warehouse_id, location_id, lot_id, condition, commitment_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     ON CONFLICT ON CONSTRAINT inventory_balances_identity_uq DO NOTHING`,
    [ctx.warehouse.id, identity.locationId, identity.lotId, identity.condition, identity.commitmentId, ctx.now],
  );
  const [row] = await ctx.manager.query<BalanceRow[]>(
    `SELECT ${BALANCE_COLUMNS} FROM wms.inventory_balances
      WHERE location_id = $1 AND lot_id = $2 AND condition = $3 AND commitment_id IS NOT DISTINCT FROM $4`,
    [identity.locationId, identity.lotId, identity.condition, identity.commitmentId],
  );
  if (!row) throw new Error('Balance upsert returned no row.');
  return toBalanceRecord(row);
}

// ---------------------------------------------------------------- movements

export interface MovementInput {
  type: MovementType;
  lotId: string;
  quantity: number;
  sourceBalanceId: string | null;
  destinationBalanceId: string | null;
  /** Business references: the task executed, or the exception reconciled. */
  taskId?: string | null;
  exceptionId?: string | null;
  /** Configured unit cost at the time of an authorized loss (BP-29); ADJUSTMENT_LOSS only. */
  unitCostSnapshot?: string | null;
}

export interface MovementRecord {
  id: string;
  type: MovementType;
  lotId: string;
  quantity: number;
  sourceBalanceId: string | null;
  destinationBalanceId: string | null;
}

const isIn = (type: MovementType): type is ExternalInMovement => (EXTERNAL_IN_MOVEMENTS as readonly string[]).includes(type);
const isOut = (type: MovementType): type is ExternalOutMovement => (EXTERNAL_OUT_MOVEMENTS as readonly string[]).includes(type);
const isInternal = (type: MovementType): type is InternalMovement => (INTERNAL_MOVEMENTS as readonly string[]).includes(type);

/**
 * Appends one movement; the database moves the quantity between its endpoints atomically.
 * Rejects a withdrawal larger than the source balance with 409 INSUFFICIENT_STOCK (the CHECK on
 * the balance is the backstop). Endpoint shape and lot mismatches are programming errors.
 */
export async function recordMovement(ctx: InventoryContext, input: MovementInput): Promise<MovementRecord> {
  const { type, lotId, quantity, sourceBalanceId, destinationBalanceId } = input;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2_147_483_647) {
    throw new RangeError('Movement quantity must be a positive integer.');
  }
  const shapeOk = isIn(type)
    ? sourceBalanceId === null && destinationBalanceId !== null
    : isOut(type)
      ? sourceBalanceId !== null && destinationBalanceId === null
      : isInternal(type) && sourceBalanceId !== null && destinationBalanceId !== null && sourceBalanceId !== destinationBalanceId;
  if (!shapeOk) throw new Error(`Movement ${type} has invalid endpoints.`);
  if (type === 'IDENTIFICATION' && !input.exceptionId) throw new Error('IDENTIFICATION requires the exception it converts.');
  if (input.unitCostSnapshot != null && type !== 'ADJUSTMENT_LOSS') throw new Error('Only ADJUSTMENT_LOSS snapshots a unit cost.');

  for (const balanceId of [sourceBalanceId, destinationBalanceId]) {
    if (balanceId === null) continue;
    const balance = await findBalance(ctx, balanceId);
    if (!balance) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
    if (balance.lotId !== lotId) throw new Error('Movement endpoints must hold the movement lot.');
    if (balanceId === sourceBalanceId && balance.quantity < quantity) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${balance.quantity} units are recorded at the source.`, {
        balanceId,
        quantity: balance.quantity,
        requested: quantity,
      });
    }
  }

  const [row] = await ctx.manager.query<{ id: string }[]>(
    `INSERT INTO wms.inventory_movements (warehouse_id, operation_id, type, lot_id, quantity, source_balance_id,
       destination_balance_id, task_id, exception_id, unit_cost_snapshot, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      ctx.warehouse.id,
      ctx.operationId,
      type,
      lotId,
      quantity,
      sourceBalanceId,
      destinationBalanceId,
      input.taskId ?? null,
      input.exceptionId ?? null,
      input.unitCostSnapshot ?? null,
      ctx.now,
    ],
  );
  if (!row) throw new Error('Movement insert returned no row.');
  return { id: row.id, type, lotId, quantity, sourceBalanceId, destinationBalanceId };
}

interface MovementRefs {
  taskId?: string | null;
  exceptionId?: string | null;
}

/** External intake (receipt, authorized gain, identification of unknown goods) into a balance. */
export async function addStock(
  ctx: InventoryContext,
  input: MovementRefs & { type: ExternalInMovement; to: BalanceIdentity; quantity: number },
): Promise<{ movement: MovementRecord; balance: BalanceRecord }> {
  const balance = await ensureBalance(ctx, input.to);
  const movement = await recordMovement(ctx, {
    type: input.type,
    lotId: input.to.lotId,
    quantity: input.quantity,
    sourceBalanceId: null,
    destinationBalanceId: balance.id,
    taskId: input.taskId,
    exceptionId: input.exceptionId,
  });
  return { movement, balance: { ...balance, quantity: balance.quantity + input.quantity, version: balance.version + 1 } };
}

/** External removal (dispatch, authorized loss, verified removal) from a balance. */
export async function removeStock(
  ctx: InventoryContext,
  input: MovementRefs & { type: ExternalOutMovement; fromBalanceId: string; quantity: number; unitCostSnapshot?: string | null },
): Promise<MovementRecord> {
  const source = await findBalance(ctx, input.fromBalanceId);
  if (!source) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
  return recordMovement(ctx, {
    type: input.type,
    lotId: source.lotId,
    quantity: input.quantity,
    sourceBalanceId: source.id,
    destinationBalanceId: null,
    taskId: input.taskId,
    exceptionId: input.exceptionId,
    unitCostSnapshot: input.unitCostSnapshot ?? null,
  });
}

/**
 * Internal move of one layer: to another location, condition or custody (commitment). Total
 * physical stock is unchanged (INV-02, INV-09) and the layer (receipt age) is preserved (BP-06).
 */
export async function moveStock(
  ctx: InventoryContext,
  input: MovementRefs & {
    type: InternalMovement;
    fromBalanceId: string;
    to: Omit<BalanceIdentity, 'lotId'>;
    quantity: number;
  },
): Promise<{ movement: MovementRecord; destination: BalanceRecord }> {
  const source = await findBalance(ctx, input.fromBalanceId);
  if (!source) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
  const destination = await ensureBalance(ctx, { ...input.to, lotId: source.lotId });
  const movement = await recordMovement(ctx, {
    type: input.type,
    lotId: source.lotId,
    quantity: input.quantity,
    sourceBalanceId: source.id,
    destinationBalanceId: destination.id,
    taskId: input.taskId,
    exceptionId: input.exceptionId,
  });
  return {
    movement,
    destination: { ...destination, quantity: destination.quantity + input.quantity, version: destination.version + 1 },
  };
}

// ---------------------------------------------------------------- unidentified goods (BP-14)

export type IdentificationContext = InventoryContext & Pick<CommandContext, 'actor' | 'audit'>;

export interface IdentifyUnidentifiedInput {
  exceptionId: string;
  skuId: string;
  batchCode: string | null;
  expiryDate: string | null;
  quantity: number;
}

/**
 * Manager identification of unidentified goods (BP-14, clarification A, D-035), atomically in the
 * calling command: a new IDENTIFICATION layer keeping the exception's original arrival time, an
 * IDENTIFICATION movement into uncommitted RESTRICTED custody at the exception's location, and the
 * exception's identified counter. Until then the goods are restricted exception custody: counted
 * in occupancy, unknown weight (BP-01), never allocated. 403 unless the actor is a manager; 404
 * for an unknown exception or one without unidentified custody; 409 INVALID_TRANSITION when it is
 * resolved; 409 INSUFFICIENT_STOCK beyond the remaining quantity.
 */
export async function identifyUnidentified(
  ctx: IdentificationContext,
  input: IdentifyUnidentifiedInput,
): Promise<{ lot: LotRecord; balance: BalanceRecord; movement: MovementRecord; remaining: number }> {
  if (ctx.actor.role !== 'MANAGER') throw new AppError(403, 'FORBIDDEN', 'Only a manager can identify unknown goods.');
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1) throw new RangeError('Identified quantity must be a positive integer.');
  const [exception] = await ctx.manager.query<
    { id: string; status: string; location_id: string; arrival_at: Date; unidentified_remaining: number }[]
  >(
    `SELECT id, status, location_id, arrival_at, unidentified_remaining FROM wms.exceptions
      WHERE warehouse_id = $1 AND id = $2 AND unidentified_quantity IS NOT NULL`,
    [ctx.warehouse.id, input.exceptionId],
  );
  if (!exception) throw new AppError(404, 'NOT_FOUND', 'Unidentified-goods exception not found.');
  if (exception.status !== 'OPEN') throw new AppError(409, 'INVALID_TRANSITION', 'The exception is already resolved.');
  if (input.quantity > exception.unidentified_remaining) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${exception.unidentified_remaining} unidentified units remain.`, {
      exceptionId: exception.id,
      remaining: exception.unidentified_remaining,
      requested: input.quantity,
    });
  }

  const sku = await requireSku(ctx, input.skuId);
  const lot = await insertLayer(ctx, sku, {
    origin: 'IDENTIFICATION',
    batchCode: input.batchCode,
    expiryDate: input.expiryDate,
    receivedAt: exception.arrival_at,
    discoveredAt: null,
    inboundLineId: null,
    provenanceExceptionId: exception.id,
  });
  const { movement, balance } = await addStock(ctx, {
    type: 'IDENTIFICATION',
    to: { locationId: exception.location_id, lotId: lot.id, condition: 'RESTRICTED', commitmentId: null },
    quantity: input.quantity,
    exceptionId: exception.id,
  });
  await ctx.manager.query(
    `UPDATE wms.exceptions
        SET unidentified_identified = unidentified_identified + $3, version = version + 1, updated_at = $4
      WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, exception.id, input.quantity, ctx.now],
  );
  const remaining = exception.unidentified_remaining - input.quantity;
  await ctx.audit({
    entityType: 'exception',
    entityId: exception.id,
    action: 'exception.identify',
    before: { unidentifiedRemaining: exception.unidentified_remaining },
    after: { unidentifiedRemaining: remaining, skuId: sku.id, lotId: lot.id, balanceId: balance.id, quantity: input.quantity },
  });
  return { lot, balance, movement, remaining };
}
