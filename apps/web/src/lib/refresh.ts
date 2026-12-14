import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Refreshes everything under `queryKey` after a committed command. Reads already in flight are
 * cancelled first: they may have started before the commit, and invalidation alone joins a first
 * load that is still running instead of starting a new one, so its older answer would stay on screen.
 */
export async function refreshAfterCommand(client: QueryClient, queryKey: QueryKey): Promise<void> {
  await client.cancelQueries({ queryKey });
  await client.invalidateQueries({ queryKey });
}
