import { commandResponseSchema, type CommandResponse, type OperationOutcome } from '@wms/contracts';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { fetchSession, sessionQueryKey } from '@/features/auth/session';
import { ApiError, apiRequest, type Parser } from './api';
import type { CommandRequest } from './command';
import { refreshAfterCommand } from './refresh';

/**
 * Reload-safe recovery for physical commands (ARCHITECTURE §4, D-024/D-033). Before a command is
 * sent, its Idempotency-Key and exact request are written to storage. If the outcome is unknown
 * (no response, a dropped connection or a gateway error), the record survives a reload so its
 * author can retry the identical request (the server applies it at most once and replays the
 * stored result) or look up its outcome with `GET operations/:key`. Nothing is ever retried
 * automatically, and conflicting actions stay disabled while a record is pending.
 *
 * What settles a record:
 * - a success, or a refusal of the first attempt (rolled back, nothing recorded);
 * - after a lost answer, only a success or a refusal that proves the key was never recorded
 *   (`provesNotRecorded`). A retry can be refused before the server looks the key up, for example
 *   because the session ended, and that says nothing about the first attempt.
 *
 * The server keeps keys per user, so a record is only ever sent or looked up as its author.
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

  /** Forgets one settled command. A newer one saved by another tab stays. */
  clear(userId: string, scope: string, key: string): void {
    if (this.get(userId, scope)?.key === key) this.storage.removeItem(this.slot(userId, scope));
  }
}

/** True when a failed request may still have been applied: the outcome must be checked, not assumed. */
export function isOutcomeUnknown(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status >= 500 || error.code === 'UNEXPECTED_RESPONSE';
}

/**
 * True when the refusal of a retry proves that the first attempt was not recorded either. The server
 * looks the key up before any business check, and only those checks answer 409. Session, access,
 * origin and validation refusals (400, 401, 403, 404) can come before the lookup, and
 * IDEMPOTENCY_CONFLICT means that the key is recorded. An answer that is not the API's own
 * (UNEXPECTED_RESPONSE, for example a proxy page) proves nothing.
 */
export function provesNotRecorded(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && !['IDEMPOTENCY_CONFLICT', 'UNEXPECTED_RESPONSE'].includes(error.code);
}

const browserStore = () => new PendingCommandStore(window.localStorage);

export type RecoveryState = 'idle' | 'sending' | 'unknown' | 'not-found';

/**
 * A command with persisted recovery. `run` sends a new command; while one is pending,
 * `retry` resends exactly it and `check` asks the server whether it was applied. The state belongs
 * to one user: `RequireRole` remounts the workspace when the signed-in user changes.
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
    async (response: CommandResponse, { key, label }: PendingCommand) => {
      store.clear(userId, scope, key);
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

  /**
   * The session cookie is shared by all tabs, so another tab may have signed in as someone else. The
   * server would then treat the key as new and apply the command again, under the wrong name.
   */
  const signedInAsAuthor = useCallback(async () => {
    const me = await fetchSession();
    if (me?.user.id === userId) return true;
    queryClient.setQueryData(sessionQueryKey, me);
    return false;
  }, [queryClient, userId]);

  const send = useCallback(
    async (command: PendingCommand, attempt: 'first' | 'retry'): Promise<T | null> => {
      const reject = (failure: unknown) => {
        store.clear(userId, scope, command.key);
        setPending(null);
        setState('idle');
        setError(failure);
        return null;
      };
      setState('sending');
      setError(null);
      try {
        if (!(await signedInAsAuthor())) {
          const failure = new Error('You are no longer signed in as the user who did this, so nothing was sent.');
          if (attempt === 'first') return reject(failure);
          throw failure;
        }
        const response = await apiRequest(command.request.path, {
          method: command.request.method,
          body: command.request.body,
          idempotencyKey: command.key,
          schema: commandResponseSchema,
        });
        return await settle(response, command);
      } catch (failure) {
        if (attempt === 'first' ? !isOutcomeUnknown(failure) : provesNotRecorded(failure)) return reject(failure);
        setError(failure);
        setState('unknown');
        return null;
      }
    },
    [settle, signedInAsAuthor, store, userId, scope],
  );

  const run = useCallback(
    (request: CommandRequest, label: string) => {
      let command: PendingCommand;
      // Saved earlier, here or in another tab: the same request goes out again as a retry.
      const saved = store.get(userId, scope);
      try {
        command = store.begin(userId, scope, request, label);
      } catch (failure) {
        // Another tab or screen left it unresolved: show that one here, so it can be settled first.
        if (saved) {
          setPending(saved);
          setState('unknown');
        }
        setError(failure);
        return Promise.resolve(null);
      }
      setPending(command);
      setSettled(null);
      return send(command, saved ? 'retry' : 'first');
    },
    [store, userId, scope, send],
  );

  const retry = useCallback(async (): Promise<T | null> => {
    if (!pending) return null;
    const saved = store.get(userId, scope);
    if (saved?.key !== pending.key) {
      // Another tab settled or discarded it. Sending it again could repeat what followed there.
      setPending(saved);
      setState(saved ? 'unknown' : 'idle');
      setError(new Error(`"${pending.label}" was already settled in another tab, so nothing was sent.`));
      await refreshAfterCommand(queryClient, invalidate);
      return null;
    }
    return send(pending, 'retry');
  }, [pending, send, store, userId, scope, queryClient, invalidate]);

  /** Looks the key up; a stored outcome settles it, absence is reported but proves nothing. */
  const check = useCallback(async (): Promise<T | null> => {
    if (!pending) return null;
    setState('sending');
    setError(null);
    try {
      if (!(await signedInAsAuthor())) throw new Error('You are no longer signed in as the user who did this.');
      const response = await apiRequest(`${operationsPath}/${pending.key}`, { schema: commandResponseSchema });
      return await settle(response, pending);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404 && failure.code === 'NOT_FOUND') {
        setState('not-found');
      } else {
        setError(failure);
        setState('unknown');
      }
      return null;
    }
  }, [pending, settle, signedInAsAuthor, operationsPath]);

  const discard = useCallback(() => {
    if (pending) store.clear(userId, scope, pending.key);
    setPending(null);
    setState('idle');
    setError(null);
  }, [pending, store, userId, scope]);

  /** Forgets a shown error only; an unresolved command stays pending. */
  const dismissError = useCallback(() => setError(null), []);

  return { pending, state, error, settled, run, retry, check, discard, dismissError, busy: state === 'sending' };
}
