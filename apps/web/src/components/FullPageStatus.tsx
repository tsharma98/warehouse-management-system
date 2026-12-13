import type { ReactNode } from 'react';

export function FullPageStatus({ title, message, action }: { title: string; message?: string; action?: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="max-w-sm space-y-3 text-center" role="status">
        <h1 className="text-lg font-semibold">{title}</h1>
        {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
        {action}
      </div>
    </main>
  );
}
