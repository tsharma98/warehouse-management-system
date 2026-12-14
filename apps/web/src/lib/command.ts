import { commandResponseSchema } from '@wms/contracts';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useState } from 'react';
import { apiRequest, type Parser } from './api';
import { refreshAfterCommand } from './refresh';

/** One business command request (ARCHITECTURE §4): every POST/PUT carries an Idempotency-Key. */
export interface CommandRequest {
  method: 'POST' | 'PUT';
  path: string;
  body: unknown;
}

/**
 * Keeps one Idempotency-Key per intended change (D-024). Submitting the same request again (for
 * example after a timeout, when the first attempt may have committed) reuses the key, so the server
 * replays the stored result instead of applying it twice. A changed request gets a new key; after
 * a success the next submission is a new change.
 */
export class CommandKeys {
  private last: { fingerprint: string; key: string } | null = null;

  constructor(private readonly generate: () => string = () => crypto.randomUUID()) {}

  keyFor(request: CommandRequest): string {
    const fingerprint = JSON.stringify([request.method, request.path, request.body]);
    if (this.last?.fingerprint !== fingerprint) this.last = { fingerprint, key: this.generate() };
    return this.last.key;
  }

  settle(): void {
    this.last = null;
  }
}

/** Sends a command and returns its result, validated with the command's own contract. */
export async function sendCommand<T>(request: CommandRequest, idempotencyKey: string, schema: Parser<T>): Promise<T> {
  const response = await apiRequest(request.path, {
    method: request.method,
    body: request.body,
    idempotencyKey,
    schema: commandResponseSchema,
  });
  return schema.parse(response.result);
}

/**
 * A business command as a mutation. Never retried automatically; the user retries, and a retry of
 * an unchanged request reuses its key. On success the given queries are refreshed.
 */
export function useCommand<T>(schema: Parser<T>, invalidate: QueryKey) {
  const [keys] = useState(() => new CommandKeys());
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CommandRequest) => sendCommand(request, keys.keyFor(request), schema),
    onSuccess: async () => {
      keys.settle();
      await refreshAfterCommand(queryClient, invalidate);
    },
  });
}
