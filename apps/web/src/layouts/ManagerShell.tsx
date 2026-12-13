import { warehouseResponseSchema } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ShellContext } from '@/features/auth/RequireRole';
import { apiRequest } from '@/lib/api';
import { SignOutButton } from './SignOutButton';

/** Desktop workspace for managers. Operational modules arrive in later slices. */
export function ManagerShell({ me, membership }: ShellContext) {
  const warehouse = useQuery({
    queryKey: ['warehouses', membership.warehouseId],
    queryFn: () => apiRequest(`/api/v1/warehouses/${membership.warehouseId}`, { schema: warehouseResponseSchema }),
  });

  return (
    <div className="flex min-h-dvh">
      <aside className="hidden w-60 shrink-0 flex-col border-r bg-card lg:flex">
        <div className="flex h-14 items-center border-b px-5 font-semibold">WMS · Manager</div>
        <nav aria-label="Manager navigation" className="flex-1 p-3">
          <span aria-current="page" className="block rounded-md bg-accent px-3 py-2 text-sm font-medium">
            Overview
          </span>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b bg-card px-6">
          <div className="min-w-0">
            <p className="truncate font-semibold">{membership.warehouseName}</p>
            <p className="text-xs text-muted-foreground">{membership.warehouseCode}</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {me.user.displayName} · Manager
            </span>
            <SignOutButton />
          </div>
        </header>

        <main className="flex-1 space-y-6 p-6">
          <h1 className="text-2xl font-semibold tracking-tight">Manager workspace</h1>
          <Card className="max-w-xl">
            <CardHeader>
              <CardTitle>Warehouse</CardTitle>
              <CardDescription>Configuration read from the server for your current membership.</CardDescription>
            </CardHeader>
            <CardContent>
              {warehouse.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
              {warehouse.isError ? (
                <p role="alert" className="text-sm text-destructive">
                  {warehouse.error.message}
                </p>
              ) : null}
              {warehouse.data ? (
                <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Name</dt>
                  <dd>{warehouse.data.name}</dd>
                  <dt className="text-muted-foreground">Code</dt>
                  <dd>{warehouse.data.code}</dd>
                  <dt className="text-muted-foreground">Time zone</dt>
                  <dd>{warehouse.data.timezone}</dd>
                  <dt className="text-muted-foreground">Currency</dt>
                  <dd>{warehouse.data.currency}</dd>
                </dl>
              ) : null}
            </CardContent>
          </Card>
          <p className="max-w-xl text-sm text-muted-foreground">
            Setup, inbound, inventory, outbound, tasks, exceptions, planning and audit are not available yet.
          </p>
        </main>
      </div>
    </div>
  );
}
