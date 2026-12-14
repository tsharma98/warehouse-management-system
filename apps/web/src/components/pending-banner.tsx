import type { ReactNode } from 'react';
import type { RecoveryState } from '@/lib/pending-command';
import { Notice } from './page';
import { Button } from './ui/button';

/**
 * A command whose answer never arrived. The saved request survives a reload; Retry resends exactly
 * it (applied at most once), Check looks its outcome up, and Discard appears only once the server
 * says it has no record of it.
 */
export function PendingBanner({
  label,
  state,
  busy,
  error,
  size = 'default',
  children,
  retryLabel = 'Retry same request',
  discardLabel = 'Discard',
  onRetry,
  onCheck,
  onDiscard,
}: {
  label: string;
  state: RecoveryState;
  busy: boolean;
  error: unknown;
  size?: 'default' | 'lg';
  children?: ReactNode;
  retryLabel?: string;
  discardLabel?: string;
  onRetry: () => void;
  onCheck: () => void;
  onDiscard: () => void;
}) {
  return (
    <Notice
      tone="warn"
      role="alert"
      title={state === 'sending' ? `Sending: ${label}…` : `Not confirmed yet: ${label}`}
      actions={
        <>
          <Button type="button" size={size} disabled={busy} onClick={onRetry}>
            {retryLabel}
          </Button>
          <Button type="button" size={size} variant="outline" disabled={busy} onClick={onCheck}>
            Check status
          </Button>
          {state === 'not-found' ? (
            <Button type="button" size={size} variant="ghost" disabled={busy} onClick={onDiscard}>
              {discardLabel}
            </Button>
          ) : null}
        </>
      }
    >
      {state === 'unknown' ? <p>No answer was received, so it may or may not have been recorded. Retry sends exactly the same request: it is recorded at most once.</p> : null}
      {state === 'not-found' ? <p>The server has no record of it yet. Retry it, or discard it only if you did not do this physically.</p> : null}
      {children}
      {error && state !== 'sending' ? <p className="text-amber-900">{error instanceof Error ? error.message : 'Request failed.'}</p> : null}
    </Notice>
  );
}
