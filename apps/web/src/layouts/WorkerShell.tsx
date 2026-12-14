import { Route, Routes } from 'react-router';
import { Brand } from '@/components/brand';
import type { ShellContext } from '@/features/auth/RequireRole';
import { TaskQueue } from '@/features/tasks/TaskQueue';
import { TaskWorkRoute } from '@/features/tasks/TaskWork';
import { SignOutButton } from './SignOutButton';

/** Mobile-first workspace for workers: their own task queue and scanner-style task execution. */
export function WorkerShell({ me, membership }: ShellContext) {
  const { warehouseId } = membership;
  const queue = (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">My tasks</h1>
      <TaskQueue warehouseId={warehouseId} basePath="/worker" />
    </div>
  );
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between gap-3 border-b bg-card px-4">
        <Brand subtitle={`${me.user.displayName} · ${membership.warehouseName}`} />
        <SignOutButton />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 p-4 pb-10">
        <Routes>
          <Route index element={queue} />
          <Route path="tasks/:taskId" element={<TaskWorkRoute warehouseId={warehouseId} userId={me.user.id} backTo="/worker" />} />
          <Route path="*" element={queue} />
        </Routes>
      </main>
    </div>
  );
}
