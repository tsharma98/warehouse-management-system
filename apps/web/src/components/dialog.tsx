import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Icon } from './icons';
import { Button } from './ui/button';

const PLACEMENT = {
  right: 'ml-auto mr-0 my-0 h-dvh max-h-none w-full max-w-lg border-l',
  left: 'ml-0 mr-auto my-0 h-dvh max-h-none w-72 max-w-[85vw] border-r',
  center: 'm-auto w-full max-w-md max-h-[90dvh] rounded-xl border',
} as const;

/**
 * Modal drawer (`right`, `left`) or confirmation (`center`) on the native <dialog>: the browser
 * traps focus, makes the page behind inert, closes on Escape and returns focus to the opener.
 * A click outside never closes it, so typed input is not lost by accident.
 *
 * Render it only while open. Keep the command hook of a form OUTSIDE it: if the answer to a
 * request is lost, closing and reopening must reuse the same Idempotency-Key (D-024).
 */
export function Dialog({
  title,
  description,
  placement = 'right',
  busy = false,
  onClose,
  children,
  hideHeader = false,
  className,
}: {
  title: string;
  description?: ReactNode;
  placement?: keyof typeof PLACEMENT;
  /** A request is in flight: the dialog stays until its outcome is known. */
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  hideHeader?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Layout effect: its cleanup runs while the dialog is still in the document, so focus can return.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      // Browsers may force-close on a repeated Escape; keep React's state in step.
      onClose={() => {
        if (ref.current && !ref.current.open) {
          if (busy) ref.current.showModal();
          else onClose();
        }
      }}
      className={cn('flex-col overflow-hidden whitespace-normal bg-card p-0 text-left text-sm font-normal text-foreground shadow-2xl open:flex', PLACEMENT[placement], className)}
    >
      <div className={cn('flex items-start justify-between gap-4 border-b px-5 py-4', hideHeader && 'sr-only')}>
        <div className="space-y-1">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {description ? <div className="text-[0.8125rem] leading-5 text-muted-foreground">{description}</div> : null}
        </div>
        <Button type="button" variant="ghost" size="icon" className="-mr-2 -mt-1.5" aria-label="Close" disabled={busy} onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </dialog>
  );
}

/** Body of a form in a dialog: scrolling fields with the actions below them. */
export function DialogBody({ children }: { children: ReactNode }) {
  return <div className="space-y-4 px-5 py-5">{children}</div>;
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t bg-card px-5 py-3.5">{children}</div>;
}
