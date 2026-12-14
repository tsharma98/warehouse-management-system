import { commandResponseSchema, type CommandResponse, type OperationOutcome } from '@wms/contracts';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { ApiError, apiRequest, type Parser } from './api';
import type { CommandRequest } from './command';
import { refreshAfterCommand } from './refresh';

/**
 * Reload-safe recovery for physical task commands (ARCHITECTURE §4, D-024/D-033). Before a command
 * is sent, its Idempotency-Key and exact request are written to storage. If the outcome is unknown
 * (no response, a dropped connection or a gateway error), the record survives a reload so the
 * worker can retry the identical request (the server applies it at most once and replays the
 * stored result) or look up its outcome with `GET operations/:key`. A definite rejection
 * (4xx: rolled back, nothing recorded) or a success clears it. Nothing is ever retried
 * automatically, and other actions on the task stay disabled while a record is pending.
 */
export interface PendingCommand {
  key: string;
  request: CommandRequest;
  /** What the worker did, for the recovery banner (e.g. "Confirm receipt of 40 units"). */
  label: string;
  createdAt: string;
}

/** The subset of Web Storage used here (localStorage in the browser, a Map in tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PREFIX = 'wms.pending-command';

const sameRequest = (a: CommandRequest, b: CommandRequest) => JSON.stringify([a.method, a.path, a.body]) === JSON.stringify([b.method, b.path, b.body]);

export class PendingCommandStore {
  constructor(
    private readonly storage: KeyValueStorage,
    private readonly generate: () => string = () => crypto.randomUUID(),
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** One slot per user and scope (a task): another user on the same device never sees it. */
  private slot(userId: string, scope: string): string {
    return `${PREFIX}:${userId}:${scope}`;
  }

  get(userId: string, scope: string): PendingCommand | null {
    const raw = this.storage.getItem(this.slot(userId, scope));
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as PendingCommand;
      return typeof value.key === 'string' && value.request && typeof value.request.path === 'string' ? value : null;
    } catch {
      return null;
    }
  }

  /**
   * Records the command about to be sent and returns it. The same request again reuses the stored
   * key; a different request while one is pending is refused (resolve the pending one first).
   */
  begin(userId: string, scope: string, request: CommandRequest, label: string): PendingCommand {
    const existing = this.get(userId, scope);
    if (existing) {
      if (sameRequest(existing.request, request)) return existing;
      throw new Error('Another action is still pending. Retry it or check its status first.');
    }
    const pending: PendingCommand = { key: this.generate(), request, label, createdAt: this.clock().toISOString() };
    this.storage.setItem(this.slot(userId, scope), JSON.stringify(pending));
    return pending;
  }

  clear(userId: string, scope: string): void {
    this.storage.removeItem(this.slot(userId, scope));
  }
}

/** True when a failed request may still have been applied: the outcome must be checked, not assumed. */
export function isOutcomeUnknown(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status >= 500 || error.code === 'UNEXPECTED_RESPONSE';
}

const browserStore = () => new PendingCommandStore(window.localStorage);

export type RecoveryState = 'idle' | 'sending' | 'unknown' | 'not-found';

/**
 * A task command with persisted recovery. `run` sends a new command; while one is pending,
 * `retry` resends exactly it and `check` asks the server whether it was applied.
 */
export function usePendingCommand<T>(options: {
  userId: string;
  scope: string;
  /** `/api/v1/warehouses/:id/operations` of the warehouse the command is sent to. */
  operationsPath: string;
  schema: Parser<T>;
  invalidate: QueryKey;
  store?: PendingCommandStore;
}) {
  const { userId, scope, operationsPath, schema, invalidate } = options;
  const [store] = useState(() => options.store ?? browserStore());
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PendingCommand | null>(() => store.get(userId, scope));
  const [state, setState] = useState<RecoveryState>(() => (store.get(userId, scope) ? 'unknown' : 'idle'));
  const [error, setError] = useState<unknown>(null);
  /** The last settled command. `HELD` means the server committed a hold instead of the requested work. */
  const [settled, setSettled] = useState<{ label: string; outcome: OperationOutcome; result: T } | null>(null);

  const settle = useCallback(
    async (response: CommandResponse, label: string) => {
      store.clear(userId, scope);
      setPending(null);
      setState('idle');
      setError(null);
      const parsed = schema.parse(response.result);
      setSettled({ label, outcome: response.outcome, result: parsed });
      await refreshAfterCommand(queryClient, invalidate);
      return parsed;
    },
    [store, userId, scope, schema, queryClient, invalidate],
  );

  const send = useCallback(
    async (command: PendingCommand): Promise<T | null> => {
      setState('sending');
      setError(null);
      try {
        const response = await apiRequest(command.request.path, {
          method: command.request.method,
          body: command.request.body,
          idempotencyKey: command.key,
          schema: commandResponseSchema,
        });
        return await settle(response, command.label);
      } catch (failure) {
        setError(failure);
        if (isOutcomeUnknown(failure)) {
          setState('unknown');
        } else {
          // Definitely rejected: the server rolled back and recorded nothing.
          store.clear(userId, scope);
          setPending(null);
          setState('idle');
        }
        return null;
      }
    },
    [settle, store, userId, scope],
  );

  const run = useCallback(
    (request: CommandRequest, label: string) => {
      let command: PendingCommand;
      try {
        command = store.begin(userId, scope, request, label);
      } catch (failure) {
        // Another tab or screen left it unresolved: show that one here, so it can be settled first.
        const stored = store.get(userId, scope);
        if (stored) {
          setPending(stored);
          setState('unknown');
        }
        setError(failure);
        return Promise.resolve(null);
      }
      setPending(command);
      setSettled(null);
      return send(command);
    },
    [store, userId, scope, send],
  );

  const retry = useCallback(() => (pending ? send(pending) : Promise.resolve(null)), [pending, send]);

  /** Looks the key up; a stored outcome settles it, absence is reported but proves nothing. */
  const check = useCallback(async () => {
    if (!pending) return;
    setState('sending');
    setError(null);
    try {
      const response = await apiRequest(`${operationsPath}/${pending.key}`, { schema: commandResponseSchema });
      await settle(response, pending.label);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) {
        setState('not-found');
      } else {
        setError(failure);
        setState('unknown');
      }
    }
  }, [pending, settle, operationsPath]);

  const discard = useCallback(() => {
    store.clear(userId, scope);
    setPending(null);
    setState('idle');
    setError(null);
  }, [store, userId, scope]);

  /** Forgets a shown error only; an unresolved command stays pending. */
  const dismissError = useCallback(() => setError(null), []);

  return { pending, state, error, settled, run, retry, check, discard, dismissError, busy: state === 'sending' };
}
