import { randomUUID } from 'node:crypto';
import type { CommandResponse as CommandResponseBody, OperationOutcome, Role } from '@wms/contracts';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';
import { localDate, systemClock, type Clock } from '../../time.js';
import { payloadHash } from './canonical.js';

/** Lock wait limit for every command transaction (ARCHITECTURE §4 target, verified by IT-K04). */
export const DEFAULT_LOCK_TIMEOUT_MS = 5_000;

const COMMAND_NAME = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const MAX_COMMAND_NAME_LENGTH = 64;
const MAX_TARGET_LENGTH = 200;

/** SQLSTATEs that mean "another transaction got in the way; retrying the same request is safe". */
const RETRYABLE_SQLSTATES = new Set([
  '55P03', // lock_not_available: lock_timeout expired
  '40P01', // deadlock_detected
]);

export interface LockedWarehouse {
  id: string;
  code: string;
  timezone: string;
  currency: string;
}

export interface AuditEvent {
  entityType: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: unknown;
}

/** What a command handler receives. Everything it reads or writes goes through `manager`. */
export interface CommandContext {
  /** The command's own transaction (READ COMMITTED). Never use a global repository or DataSource. */
  readonly manager: EntityManager;
  /** The warehouse row, locked FOR UPDATE until commit or rollback. */
  readonly warehouse: LockedWarehouse;
  /** The actor, revalidated under the warehouse lock, with their current role. */
  readonly actor: { userId: string; role: Role };
  /** The entity the command acts on, as given by the route (for example a task id). */
  readonly target: string;
  /** Id of the operation record committed with this command; history rows reference it. */
  readonly operationId: string;
  /** The command's instant: read once from the injected clock after the warehouse lock was taken. */
  readonly now: Date;
  /** `now` as the warehouse's local calendar date, `YYYY-MM-DD`. */
  readonly businessDate: string;
  /** Appends an audit event for this operation, inside this transaction. */
  audit(event: AuditEvent): Promise<void>;
}

/**
 * Returning commits the command's writes together with its operation record. A committed
 * business hold returns `HELD` (always HTTP 200). To reject or fail, throw: everything rolls back
 * and nothing is recorded under the key.
 */
export type CommandOutcome<R> =
  | { outcome: 'APPLIED'; result: R; status?: 200 | 201 }
  | { outcome: 'HELD'; result: R };

export interface CommandDefinition<P, R> {
  /** Stable name such as `task.start`. Compared on replay together with target and payload. */
  readonly name: string;
  /** Roles that may execute a new operation. Assignment and state checks belong in `execute`. */
  readonly roles: readonly Role[];
  /** The actor's stated reason, taken from the validated payload and recorded on the operation. */
  readonly reason?: (payload: P) => string | undefined;
  execute(ctx: CommandContext, payload: P): Promise<CommandOutcome<R>>;
}

export interface CommandRequest<P> {
  warehouseId: string;
  /** The authenticated session's user; revalidated under the warehouse lock. */
  actor: { userId: string; sessionId: string };
  idempotencyKey: string;
  target: string;
  /** The schema-validated payload. Its canonical JSON is hashed for replay comparison. */
  payload: P;
}

export interface CommandResponse {
  status: number;
  body: CommandResponseBody;
}

export interface CommandRunner {
  run<P, R>(command: CommandDefinition<P, R>, request: CommandRequest<P>): Promise<CommandResponse>;
}

export interface CommandRunnerOptions {
  dataSource: DataSource;
  clock?: Clock;
  lockTimeoutMs?: number;
  /** Optional lifecycle effects, inside the transaction; never called on replay. */
  afterExecute?: (ctx: CommandContext, commandName: string) => Promise<void>;
}

export interface OperationRow {
  id: string;
  idempotency_key: string;
  command: string;
  target: string;
  request_hash: string;
  http_status: number;
  outcome: OperationOutcome;
  result: unknown;
  reason: string | null;
  created_at: Date;
}

type Queryable = Pick<EntityManager, 'query'>;

const OPERATION_COLUMNS =
  'id, idempotency_key, command, target, request_hash, http_status, outcome, result, reason, created_at';

/** The stored operation of one actor's key in one warehouse (one SQL statement), if any. */
export async function findOperation(
  db: Queryable,
  warehouseId: string,
  actorUserId: string,
  idempotencyKey: string,
): Promise<OperationRow | undefined> {
  const [row] = await db.query<OperationRow[]>(
    `SELECT ${OPERATION_COLUMNS} FROM wms.operations
      WHERE warehouse_id = $1 AND actor_user_id = $2 AND idempotency_key = $3`,
    [warehouseId, actorUserId, idempotencyKey],
  );
  return row;
}

/** The response for a stored operation. The first execution and every replay are built from the row. */
export function operationResponse(row: OperationRow, replayed: boolean): CommandResponse {
  return {
    status: row.http_status,
    body: {
      operationId: row.id,
      idempotencyKey: row.idempotency_key,
      command: row.command,
      target: row.target,
      outcome: row.outcome,
      reason: row.reason,
      recordedAt: row.created_at.toISOString(),
      replayed,
      result: row.result,
    },
  };
}

function sqlState(error: unknown): unknown {
  const candidate = error as { code?: unknown; driverError?: { code?: unknown } } | null;
  return candidate?.code ?? candidate?.driverError?.code;
}

export function isRetryableConflict(error: unknown): boolean {
  const code = sqlState(error);
  return typeof code === 'string' && RETRYABLE_SQLSTATES.has(code);
}

const toJson = (value: unknown): string | null => (value === undefined ? null : JSON.stringify(value));

/**
 * The transactional command kernel (ARCHITECTURE §4, D-023–D-026). One call is one atomic business
 * operation:
 *
 *  1. READ COMMITTED transaction with a local lock timeout.
 *  2. Lock the warehouse row FOR UPDATE before any other lock or mutable read (D-016). Lock order
 *     continues warehouse → user (FOR SHARE) → sessions, as D-031 requires.
 *  3. Revalidate the actor: user active, session live, membership active.
 *  4. Look up the key before any current-state or assignment check. A stored operation with the
 *     same command, target and canonical payload hash is replayed without executing; any
 *     difference is a 409.
 *  5. Otherwise check the role, read the clock, run the handler, and insert the operation record
 *     last (history rows reference it through deferred foreign keys), all in one commit.
 *
 * Lock timeouts and deadlocks roll back and surface as a retryable 503.
 */
export function createCommandRunner({
  dataSource,
  clock = systemClock,
  lockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
  afterExecute,
}: CommandRunnerOptions): CommandRunner {
  if (!Number.isSafeInteger(lockTimeoutMs) || lockTimeoutMs < 1) {
    throw new RangeError('lockTimeoutMs must be a positive integer.');
  }

  async function execute<P, R>(
    manager: EntityManager,
    command: CommandDefinition<P, R>,
    request: CommandRequest<P>,
    requestHash: string,
    reason: string | null,
  ): Promise<CommandResponse> {
    const { userId, sessionId } = request.actor;
    await manager.query(`SELECT set_config('lock_timeout', $1, true)`, [`${lockTimeoutMs}ms`]);

    const [warehouse] = await manager.query<LockedWarehouse[]>(
      `SELECT id, code, timezone, currency FROM wms.warehouses WHERE id = $1 FOR UPDATE`,
      [request.warehouseId],
    );
    if (!warehouse) throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');

    // FOR SHARE serializes with deactivation and credential resets (which UPDATE the user row) but
    // not with other commands or logins. The session is read by a separate statement so that, under
    // READ COMMITTED, it sees a revocation committed while this transaction waited for the lock.
    const [user] = await manager.query<{ active: boolean }[]>(
      `SELECT active FROM wms.users WHERE id = $1 FOR SHARE`,
      [userId],
    );
    const [session] = await manager.query<{ id: string }[]>(
      `SELECT id FROM wms.user_sessions
        WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > statement_timestamp()`,
      [sessionId, userId],
    );
    if (!user?.active || !session) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.');
    // Membership and role changes are warehouse-critical commands, so they serialize on the lock held here.
    const [membership] = await manager.query<{ role: Role }[]>(
      `SELECT role FROM wms.warehouse_memberships WHERE warehouse_id = $1 AND user_id = $2 AND active`,
      [warehouse.id, userId],
    );
    if (!membership) throw new AppError(403, 'FORBIDDEN', 'You do not have access to this resource.');

    const existing = await findOperation(manager, warehouse.id, userId, request.idempotencyKey);
    if (existing) {
      if (existing.command !== command.name || existing.target !== request.target || existing.request_hash !== requestHash) {
        throw new AppError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'This Idempotency-Key was already used for a different request. Use a new key for a new request.',
        );
      }
      // Historical replay: the stored result of this actor's own operation, whatever the current
      // state, assignment or role. Nothing is executed or written.
      return operationResponse(existing, true);
    }

    if (!command.roles.includes(membership.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this resource.');
    }

    const now = clock.now();
    const operationId = randomUUID();
    const ctx: CommandContext = {
      manager,
      warehouse,
      actor: { userId, role: membership.role },
      target: request.target,
      operationId,
      now,
      businessDate: localDate(now, warehouse.timezone),
      async audit(event) {
        await manager.query(
          `INSERT INTO wms.audit_events (operation_id, entity_type, entity_id, action, before, after, created_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)`,
          [operationId, event.entityType, event.entityId, event.action, toJson(event.before), toJson(event.after), now],
        );
      },
    };

    const outcome = await command.execute(ctx, request.payload);
    await afterExecute?.(ctx, command.name);

    // JSON.stringify returns undefined (despite its type) for undefined, functions and symbols.
    const result = JSON.stringify(outcome.result) as string | undefined;
    if (result === undefined) throw new Error(`${command.name} returned no JSON result.`);
    const status = outcome.outcome === 'APPLIED' ? (outcome.status ?? 200) : 200;
    const [row] = await manager.query<OperationRow[]>(
      `INSERT INTO wms.operations
         (id, warehouse_id, actor_user_id, idempotency_key, command, target, request_hash,
          http_status, outcome, result, reason, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)
       RETURNING ${OPERATION_COLUMNS}`,
      [
        operationId,
        warehouse.id,
        userId,
        request.idempotencyKey,
        command.name,
        request.target,
        requestHash,
        status,
        outcome.outcome,
        result,
        reason,
        now,
      ],
    );
    if (!row) throw new Error('Operation insert returned no row.');
    return operationResponse(row, false);
  }

  return {
    async run(command, request) {
      if (!COMMAND_NAME.test(command.name) || command.name.length > MAX_COMMAND_NAME_LENGTH) {
        throw new Error(`Invalid command name: ${command.name}`);
      }
      if (request.target.length < 1 || request.target.length > MAX_TARGET_LENGTH) {
        throw new Error('Invalid command target.');
      }
      // Outside the transaction: a payload that cannot be canonicalized never reaches the database.
      const requestHash = payloadHash(request.payload);
      const reason = command.reason?.(request.payload) ?? null;
      try {
        return await dataSource.transaction('READ COMMITTED', (manager) =>
          execute(manager, command, request, requestHash, reason),
        );
      } catch (error) {
        // The transaction has already rolled back. Retrying the same request with the same key is safe.
        if (isRetryableConflict(error)) {
          throw new AppError(
            503,
            'SERVICE_UNAVAILABLE',
            'The warehouse is busy. Retry the same request with the same Idempotency-Key.',
          );
        }
        throw error;
      }
    },
  };
}
