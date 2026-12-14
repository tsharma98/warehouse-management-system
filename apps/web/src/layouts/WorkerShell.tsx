import { Route, Routes } from 'react-router';
import type { ShellContext } from '@/features/auth/RequireRole';
import { TaskQueue } from '@/features/tasks/TaskQueue';
import { TaskWorkRoute } from '@/features/tasks/TaskWork';
import { SignOutButton } from './SignOutButton';

/** Mobile-first workspace for workers: their own task queue and scanner-style task execution. */
export function WorkerShell({ me, membership }: ShellContext) {
  const { warehouseId } = membership;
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
        <Routes>
          <Route index element={<TaskQueue warehouseId={warehouseId} basePath="/worker" />} />
          <Route path="tasks/:taskId" element={<TaskWorkRoute warehouseId={warehouseId} userId={me.user.id} backTo="/worker" />} />
          <Route path="*" element={<TaskQueue warehouseId={warehouseId} basePath="/worker" />} />
        </Routes>
      </main>
    </div>
  );
}
