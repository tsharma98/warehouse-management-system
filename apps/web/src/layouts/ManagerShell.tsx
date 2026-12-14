import { PlanningPage } from '@/features/planning/PlanningPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { AdjustmentsPage } from '@/features/adjustments/AdjustmentsPage';
import { warehouseResponseSchema } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Route, Routes } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ShellContext } from '@/features/auth/RequireRole';
import { InboundOrderCreatePage } from '@/features/inbound/InboundOrderCreatePage';
import { InboundOrderPage } from '@/features/inbound/InboundOrderPage';
import { InboundOrdersPage } from '@/features/inbound/InboundOrdersPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { LocationEditorPage } from '@/features/setup/LocationEditorPage';
import { LocationsPage } from '@/features/setup/LocationsPage';
import { SkuEditorPage } from '@/features/setup/SkuEditorPage';
import { SkusPage } from '@/features/setup/SkusPage';
import { ZonesPage } from '@/features/setup/ZonesPage';
import { ExceptionsPage } from '@/features/tasks/ExceptionsPage';
import { TaskQueue } from '@/features/tasks/TaskQueue';
import { TasksPage } from '@/features/tasks/TasksPage';
import { TaskWorkRoute } from '@/features/tasks/TaskWork';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';
import { SignOutButton } from './SignOutButton';

const NAV = [
  { to: '/manager/planning', label: 'Intelligence & planning', end: false },
  { to: '/manager/orders', label: 'Orders', end: false },
  { to: '/manager/adjustments', label: 'Adjustments', end: false },
  { to: '/manager', label: 'Overview', end: true },
  { to: '/manager/inbound', label: 'Inbound', end: false },
  { to: '/manager/tasks', label: 'Tasks', end: false },
  { to: '/manager/exceptions', label: 'Exceptions', end: false },
  { to: '/manager/my-tasks', label: 'My tasks', end: false },
  { to: '/manager/inventory', label: 'Inventory', end: false },
  { to: '/manager/setup/locations', label: 'Locations', end: false },
  { to: '/manager/setup/skus', label: 'SKUs', end: false },
  { to: '/manager/setup/zones', label: 'Zones', end: false },
] as const;

function useWarehouse(warehouseId: string) {
  return useQuery({
    queryKey: ['warehouses', warehouseId],
    queryFn: () => apiRequest(`/api/v1/warehouses/${warehouseId}`, { schema: warehouseResponseSchema }),
  });
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'block whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium',
    isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
  );

/** Desktop workspace for managers. Every view and command is authorized again by the server. */
export function ManagerShell({ me, membership }: ShellContext) {
  const { warehouseId } = membership;
  const warehouse = useWarehouse(warehouseId);

  return (
    <div className="flex min-h-dvh">
      <aside className="hidden w-56 shrink-0 flex-col border-r bg-card lg:flex">
        <div className="flex h-14 items-center border-b px-5 font-semibold">WMS · Manager</div>
        <nav aria-label="Manager navigation" className="flex-1 space-y-1 p-3">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={navLinkClass}>
              {item.label}
            </NavLink>
          ))}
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
        <nav aria-label="Manager sections" className="flex gap-1 overflow-x-auto border-b bg-card px-3 py-2 lg:hidden">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={navLinkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <main className="min-w-0 flex-1 p-6">
          <Routes>
            <Route path="planning" element={<PlanningPage warehouseId={warehouseId} userId={me.user.id} />} />
            <Route path="orders" element={<OrdersPage warehouseId={warehouseId} userId={me.user.id} />} />
            <Route path="adjustments" element={<AdjustmentsPage warehouseId={warehouseId} />} />
            <Route index element={<Overview warehouse={warehouse} />} />
            <Route path="inbound" element={<InboundOrdersPage warehouseId={warehouseId} />} />
            <Route path="inbound/new" element={<InboundOrderCreatePage warehouseId={warehouseId} />} />
            <Route path="inbound/:orderId" element={<InboundOrderPage warehouseId={warehouseId} timezone={warehouse.data?.timezone} />} />
            <Route path="tasks" element={<TasksPage warehouseId={warehouseId} />} />
            <Route path="exceptions" element={<ExceptionsPage warehouseId={warehouseId} timezone={warehouse.data?.timezone} />} />
            <Route
              path="my-tasks"
              element={
                <div className="max-w-md space-y-4">
                  <h1 className="text-2xl font-semibold tracking-tight">My tasks</h1>
                  <TaskQueue warehouseId={warehouseId} basePath="/manager/my-tasks" />
                </div>
              }
            />
            <Route
              path="my-tasks/tasks/:taskId"
              element={
                <div className="max-w-md">
                  <TaskWorkRoute warehouseId={warehouseId} userId={me.user.id} backTo="/manager/my-tasks" />
                </div>
              }
            />
            <Route path="inventory" element={<InventoryPage warehouseId={warehouseId} timezone={warehouse.data?.timezone} />} />
            <Route path="setup/zones" element={<ZonesPage warehouseId={warehouseId} />} />
            <Route path="setup/locations" element={<LocationsPage warehouseId={warehouseId} />} />
            <Route path="setup/locations/new" element={<LocationEditorPage warehouseId={warehouseId} />} />
            <Route path="setup/locations/:locationId" element={<LocationEditorPage warehouseId={warehouseId} />} />
            <Route path="setup/skus" element={<SkusPage warehouseId={warehouseId} />} />
            <Route path="setup/skus/new" element={<SkuEditorPage warehouseId={warehouseId} />} />
            <Route path="setup/skus/:skuId" element={<SkuEditorPage warehouseId={warehouseId} />} />
            <Route
              path="*"
              element={
                <div className="space-y-3">
                  <h1 className="text-lg font-semibold">Page not found</h1>
                  <Button asChild variant="outline">
                    <Link to="/manager">Back to overview</Link>
                  </Button>
                </div>
              }
            />
          </Routes>
        </main>
      </div>
    </div>
  );
}

function Overview({ warehouse }: { warehouse: ReturnType<typeof useWarehouse> }) {
  return (
    <div className="space-y-6">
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
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link to="/manager/inbound">Inbound</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/manager/inventory">View inventory</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/manager/setup/locations">Set up locations</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/manager/setup/skus">Set up SKUs</Link>
        </Button>
      </div>
      <p className="max-w-xl text-sm text-muted-foreground">Use Orders for outbound operations and Intelligence & planning for forecasts, workforce and financial estimates.</p>
    </div>
  );
}
