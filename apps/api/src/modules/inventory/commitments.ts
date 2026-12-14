import type { CommitmentBucket } from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext } from '../operations/run-command.js';
import { findBalanceState } from './stock-state.js';

/**
 * Commitment accounting (D-020; ARCHITECTURE §2 "Commitments"). Q = S + F + D + H + R, all
 * nonnegative, Q fixed at creation:
 * - S storage-backed reservation on the source balance (no stock moves when reserving);
 * - F physical fulfilment custody: balances whose commitment_id is this commitment. The database
 *   checks F = Σ that custody at COMMIT, so every F change must come with the matching movement in
 *   the same command (pick S→F with a PICK move into custody, dispatch F→H with the DISPATCH removal,
 *   recovery F→R / F→D with the RECOVERY move out of custody, loss F→D with the ADJUSTMENT_LOSS);
 * - D deficit, H dispatched, R released.
 *
 * Allowed transitions are exactly those of the architecture: pick S→F, dispatch F→H, loss or
 * expiry S→D / F→D, cancellation S→R and D→R, verified recovery F→R. Nothing returns to S; a
 * replacement is a new commitment linked through `replacesCommitmentId` (old D→R in the same
 * command).
 */
export type CommitmentContext = Pick<CommandContext, 'manager' | 'warehouse' | 'operationId' | 'now' | 'businessDate' | 'audit'>;

export const ALLOWED_TRANSITIONS: ReadonlyArray<readonly [CommitmentBucket, CommitmentBucket]> = [
  ['S', 'F'],
  ['S', 'D'],
  ['S', 'R'],
  ['F', 'H'],
  ['F', 'D'],
  ['F', 'R'],
  ['D', 'R'],
];

export interface CommitmentRecord {
  id: string;
  orderLineId: string;
  sourceBalanceId: string;
  lotId: string;
  replacesCommitmentId: string | null;
  q: number;
  s: number;
  f: number;
  d: number;
  h: number;
  r: number;
  version: number;
}

interface CommitmentRow {
  id: string;
  order_line_id: string;
  source_balance_id: string;
  lot_id: string;
  replaces_commitment_id: string | null;
  q: number;
  s: number;
  f: number;
  d: number;
  h: number;
  r: number;
  version: number;
}

const COMMITMENT_COLUMNS = 'id, order_line_id, source_balance_id, lot_id, replaces_commitment_id, q, s, f, d, h, r, version';

const toRecord = (row: CommitmentRow): CommitmentRecord => ({
  id: row.id,
  orderLineId: row.order_line_id,
  sourceBalanceId: row.source_balance_id,
  lotId: row.lot_id,
  replacesCommitmentId: row.replaces_commitment_id,
  q: row.q,
  s: row.s,
  f: row.f,
  d: row.d,
  h: row.h,
  r: row.r,
  version: row.version,
});

const buckets = (c: CommitmentRecord) => ({ q: c.q, s: c.s, f: c.f, d: c.d, h: c.h, r: c.r });

export async function findCommitment(ctx: Pick<CommandContext, 'manager' | 'warehouse'>, id: string): Promise<CommitmentRecord | undefined> {
  const [row] = await ctx.manager.query<CommitmentRow[]>(
    `SELECT ${COMMITMENT_COLUMNS} FROM wms.commitments WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, id],
  );
  return row ? toRecord(row) : undefined;
}

export interface CreateCommitmentInput {
  /** The order line this commitment serves (FK added by RESERVE-ADJUST with `order_lines`). */
  orderLineId: string;
  /** An eligible storage balance with at least `quantity` available (INV-03). */
  sourceBalanceId: string;
  quantity: number;
  /** Deficit lineage: the commitment this one replaces (its D→R happens in the same command). */
  replacesCommitmentId?: string | null;
}

/**
 * Reserves `quantity` of one eligible balance as S. Eligibility and availability are evaluated on
 * the command's business date: the balance must be eligible (409 INELIGIBLE_STOCK, with reasons)
 * and `quantity` ≤ quantity − S − independent claims (409 INSUFFICIENT_STOCK). Planning which
 * balances to reserve (FEFO/FIFO, whole-order atomicity) is RESERVE-ADJUST's.
 */
export async function createCommitment(ctx: CommitmentContext, input: CreateCommitmentInput): Promise<CommitmentRecord> {
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1) throw new RangeError('Commitment quantity must be a positive integer.');
  const source = await findBalanceState(ctx.manager, ctx.warehouse.id, input.sourceBalanceId, ctx.businessDate);
  if (!source) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
  if (!source.eligible) {
    throw new AppError(409, 'INELIGIBLE_STOCK', 'The source balance is not eligible for allocation.', {
      balanceId: source.id,
      reasons: source.ineligibleReasons,
    });
  }
  if (input.quantity > source.available) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${source.available} units of this balance are available.`, {
      balanceId: source.id,
      available: source.available,
      requested: input.quantity,
    });
  }
  if (input.replacesCommitmentId && !(await findCommitment(ctx, input.replacesCommitmentId))) {
    throw new AppError(404, 'NOT_FOUND', 'Replaced commitment not found.');
  }

  const [row] = await ctx.manager.query<CommitmentRow[]>(
    `INSERT INTO wms.commitments (warehouse_id, order_line_id, source_balance_id, lot_id, q, s, replaces_commitment_id,
                                  operation_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $8)
     RETURNING ${COMMITMENT_COLUMNS}`,
    [ctx.warehouse.id, input.orderLineId, source.id, source.lotId, input.quantity, input.replacesCommitmentId ?? null, ctx.operationId, ctx.now],
  );
  if (!row) throw new Error('Commitment insert returned no row.');
  const commitment = toRecord(row);
  await ctx.audit({ entityType: 'commitment', entityId: commitment.id, action: 'commitment.create', after: { ...buckets(commitment), sourceBalanceId: source.id, orderLineId: input.orderLineId, replacesCommitmentId: commitment.replacesCommitmentId } });
  return commitment;
}

const COLUMN: Record<CommitmentBucket, 's' | 'f' | 'd' | 'h' | 'r'> = { S: 's', F: 'f', D: 'd', H: 'h', R: 'r' };

export interface ShiftCommitmentInput {
  commitmentId: string;
  from: CommitmentBucket;
  to: CommitmentBucket;
  quantity: number;
}

/**
 * Moves `quantity` between two buckets of one commitment, audited with before/after buckets.
 * 409 INVALID_TRANSITION for a transition the architecture does not allow or a bucket that holds
 * less than `quantity`.
 */
export async function shiftCommitment(ctx: CommitmentContext, input: ShiftCommitmentInput): Promise<CommitmentRecord> {
  const { from, to, quantity } = input;
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new RangeError('Shift quantity must be a positive integer.');
  if (!ALLOWED_TRANSITIONS.some(([a, b]) => a === from && b === to)) {
    throw new AppError(409, 'INVALID_TRANSITION', `A commitment cannot move quantity from ${from} to ${to}.`);
  }
  const before = await findCommitment(ctx, input.commitmentId);
  if (!before) throw new AppError(404, 'NOT_FOUND', 'Commitment not found.');
  if (before[COLUMN[from]] < quantity) {
    throw new AppError(409, 'INVALID_TRANSITION', `The commitment holds only ${before[COLUMN[from]]} in ${from}.`, {
      commitmentId: before.id,
      bucket: from,
      held: before[COLUMN[from]],
      requested: quantity,
    });
  }
  const fromColumn = COLUMN[from];
  const toColumn = COLUMN[to];
  // TypeORM returns [rows, count] for UPDATE … RETURNING, so the row is read back instead.
  await ctx.manager.query(
    `UPDATE wms.commitments
        SET ${fromColumn} = ${fromColumn} - $3, ${toColumn} = ${toColumn} + $3, version = version + 1, updated_at = $4
      WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, before.id, quantity, ctx.now],
  );
  const after = await findCommitment(ctx, before.id);
  if (!after) throw new Error('Commitment disappeared during update.');
  await ctx.audit({
    entityType: 'commitment',
    entityId: after.id,
    action: `commitment.${from.toLowerCase()}-to-${to.toLowerCase()}`,
    before: buckets(before),
    after: buckets(after),
  });
  return after;
}
