import { ErrorMessage, Notice } from '@/components/page';
import { PendingBanner } from '@/components/pending-banner';
import type { CustodyCommand } from './useCustodyCommand';

/** Page-level state of the custody command: what is unresolved, refused after a retry, or just recorded. */
export function CustodyRecovery({ command }: { command: CustodyCommand }) {
  return (
    <>
      {command.pending ? (
        <PendingBanner label={command.pending.label} state={command.state} busy={command.busy} error={command.error} onRetry={() => void command.retry()} onCheck={() => void command.check()} onDiscard={command.discard}>
          <p>Do not report, remove or identify these goods again until this is settled.</p>
        </PendingBanner>
      ) : null}
      {command.recoveryError ? <ErrorMessage error={command.recoveryError} /> : null}
      {command.settled ? (
        <Notice tone="good" role="status">
          <p>{command.settled.label}: recorded.</p>
        </Notice>
      ) : null}
    </>
  );
}
