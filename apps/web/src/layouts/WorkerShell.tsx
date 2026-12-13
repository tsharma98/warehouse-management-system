import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ShellContext } from '@/features/auth/RequireRole';
import { SignOutButton } from './SignOutButton';

/** Mobile-first workspace for workers: their own task queue (task execution arrives later). */
export function WorkerShell({ me, membership }: ShellContext) {
  return (
    <div className="flex min-h-dvh flex-col bg-muted">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between gap-3 border-b bg-card px-4">
        <div className="min-w-0">
          <p className="truncate text-xs text-muted-foreground">
            {membership.warehouseName} · {me.user.displayName}
          </p>
          <h1 className="font-semibold">My tasks</h1>
        </div>
        <SignOutButton />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 p-4">
        <Card>
          <CardHeader>
            <CardTitle>No tasks assigned</CardTitle>
            <CardDescription>
              Tasks assigned to you will appear here. Task execution is not available yet.
            </CardDescription>
          </CardHeader>
        </Card>
      </main>
    </div>
  );
}
