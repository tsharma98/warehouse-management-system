import type { FormEvent, ReactNode } from 'react';
import { isOutcomeUnknown } from '@/lib/pending-command';
import { Dialog, DialogActions, DialogBody } from './dialog';
import { ErrorMessage } from './page';
import { Button } from './ui/button';

/** The parts of a `useCommand` mutation a dialog needs. */
interface DialogCommand {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  reset: () => void;
}

/**
 * Clears an old result before a dialog opens for another change. An error whose outcome is unknown
 * stays visible: that request may have been applied.
 */
export function clearSettled(command: DialogCommand): void {
  if (!command.isPending && !(command.isError && isOutcomeUnknown(command.error))) command.reset();
}

/**
 * A form for one command in a drawer. The command itself belongs to the page that opens the
 * dialog, so closing and reopening after a lost answer still reuses its Idempotency-Key (D-024).
 */
export function CommandDialog({
  title,
  description,
  formLabel,
  submitLabel,
  danger = false,
  disabled = false,
  placement,
  dismissLabel = 'Back',
  nativeValidation = false,
  command,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description?: ReactNode;
  formLabel?: string;
  submitLabel: string;
  danger?: boolean;
  disabled?: boolean;
  placement?: 'right' | 'center';
  dismissLabel?: string;
  /** Let the browser check `required`, `min` and `step` before submitting. */
  nativeValidation?: boolean;
  command: DialogCommand;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog title={title} description={description} placement={placement} busy={command.isPending} onClose={onClose}>
      <form
        aria-label={formLabel ?? title}
        noValidate={!nativeValidation}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <DialogBody>
          {children}
          {command.isError ? <ErrorMessage error={command.error} /> : null}
        </DialogBody>
        <DialogActions>
          <Button type="button" variant="outline" disabled={command.isPending} onClick={onClose}>
            {dismissLabel}
          </Button>
          <Button type="submit" variant={danger ? 'dangerSolid' : 'default'} disabled={command.isPending || disabled}>
            {submitLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
