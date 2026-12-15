import { warehouseResponseSchema } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router';
import { Brand } from '@/components/brand';
import { Dialog } from '@/components/dialog';
import { Icon } from '@/components/icons';
import { PageHeader } from '@/components/page';
import { Button } from '@/components/ui/button';
import { AdjustmentsPage } from '@/features/adjustments/AdjustmentsPage';
import { AuditPage } from '@/features/audit/AuditPage';
import type { ShellContext } from '@/features/auth/RequireRole';
import { FloorPlanPage } from '@/features/floor-plan/FloorPlanPage';
import { InboundOrderCreatePage } from '@/features/inbound/InboundOrderCreatePage';
import { InboundOrderPage } from '@/features/inbound/InboundOrderPage';
import { InboundOrdersPage } from '@/features/inbound/InboundOrdersPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { OrderEditorPage } from '@/features/orders/OrderEditorPage';
import { OrderPage } from '@/features/orders/OrderPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { OverviewPage } from '@/features/overview/OverviewPage';
import { PlanningPage } from '@/features/planning/PlanningPage';
import { ReplenishmentPage } from '@/features/replenishment/ReplenishmentPage';
import { LocationEditorPage } from '@/features/setup/LocationEditorPage';
import { LocationsPage } from '@/features/setup/LocationsPage';
import { SkuEditorPage } from '@/features/setup/SkuEditorPage';
import { SkusPage } from '@/features/setup/SkusPage';
import { ZonesPage } from '@/features/setup/ZonesPage';
import { ExceptionsPage } from '@/features/tasks/ExceptionsPage';
import { useExceptions } from '@/features/tasks/data';
import { TaskQueue } from '@/features/tasks/TaskQueue';
import { TasksPage } from '@/features/tasks/TasksPage';
import { TaskWorkRoute } from '@/features/tasks/TaskWork';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';
import { locate, NAVIGATION } from './navigation';
import { SignOutButton } from './SignOutButton';

function useWarehouse(warehouseId: string) {
  return useQuery({
    queryKey: ['warehouses', warehouseId],
    queryFn: () => apiRequest(`/api/v1/warehouses/${warehouseId}`, { schema: warehouseResponseSchema }),
  });
}

/** Open exceptions, shown beside the menu entry where they are handled. */
function OpenExceptionCount({ warehouseId }: { warehouseId: string }) {
  const exceptions = useExceptions(warehouseId, { status: 'OPEN', limit: 1, offset: 0 });
  const total = exceptions.data?.page.total ?? 0;
  if (total === 0) return null;
  return (
    <span className="ml-auto rounded-full bg-sidebar-count px-1.5 text-xs font-semibold leading-5 tabular-nums text-sidebar-count-foreground">
      {total > 99 ? '99+' : total}
      <span className="sr-only"> open</span>
    </span>
  );
}

function Navigation({ label, warehouseId, onNavigate }: { label: string; warehouseId: string; onNavigate?: () => void }) {
  return (
    <nav aria-label={label} className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
      {NAVIGATION.map((section) => (
        <div key={section.title}>
          <p className="px-2.5 pb-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-sidebar-muted">{section.title}</p>
          <ul className="space-y-0.5">
            {section.items.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end ?? false}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[0.8125rem] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-indicator lg:py-1.5',
                      isActive
                        ? 'bg-sidebar-accent text-sidebar-active before:absolute before:inset-y-1.5 before:-left-3 before:w-[3px] before:rounded-r before:bg-sidebar-indicator'
                        : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-active',
                    )
                  }
                >
                  <Icon name={item.icon} className="size-4 text-sidebar-icon group-aria-[current=page]:text-sidebar-active-icon" />
                  <span className="truncate">{item.label}</span>
                  {item.to === '/manager/exceptions' ? <OpenExceptionCount warehouseId={warehouseId} /> : null}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Desktop workspace for managers. Every view and command is authorized again by the server. */
export function ManagerShell({ me, membership }: ShellContext) {
  const { warehouseId } = membership;
  const warehouse = useWarehouse(warehouseId);
  const here = locate(useLocation().pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const warehouseLabel = `${membership.warehouseName} · ${membership.warehouseCode}`;

  return (
    <div className="flex min-h-dvh">
      <a href="#content" className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow-lg focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-sidebar lg:flex">
        <div className="flex h-14 items-center border-b border-sidebar-border px-4">
          <Brand inverse subtitle={warehouseLabel} />
        </div>
        <Navigation label="Manager navigation" warehouseId={warehouseId} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b bg-card px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button type="button" variant="outline" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
              <Icon name="menu" className="size-5" />
            </Button>
            {here ? (
              <p className="flex min-w-0 items-center gap-1.5 text-sm">
                <span className="hidden text-muted-foreground sm:inline">{here.section}</span>
                <Icon name="chevronRight" className="hidden size-3.5 text-muted-foreground/70 sm:block" />
                <span className="truncate font-medium">{here.item.label}</span>
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-right text-sm leading-tight sm:block">
              <span className="block font-medium">{me.user.displayName}</span>
              <span className="block text-xs text-muted-foreground">Manager</span>
            </span>
            <SignOutButton />
          </div>
        </header>
        {menuOpen ? (
          <Dialog title="Menu" placement="left" hideHeader onClose={() => setMenuOpen(false)} className="border-sidebar-border bg-sidebar text-sidebar-foreground">
            <div className="flex items-center justify-between border-b border-sidebar-border px-4 py-3">
              <Brand inverse subtitle={warehouseLabel} />
              <Button type="button" variant="ghost" size="icon" aria-label="Close menu" className="text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-active" onClick={() => setMenuOpen(false)}>
                <Icon name="close" />
              </Button>
            </div>
            <Navigation label="Manager sections" warehouseId={warehouseId} onNavigate={() => setMenuOpen(false)} />
          </Dialog>
        ) : null}

        <main id="content" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-[100rem] flex-1 p-4 outline-none lg:p-6">
          <Routes>
            <Route path="planning" element={<PlanningPage warehouseId={warehouseId} userId={me.user.id} />} />
            <Route path="orders" element={<OrdersPage warehouseId={warehouseId} userId={me.user.id} />} />
            <Route path="orders/new" element={<OrderEditorPage warehouseId={warehouseId} />} />
            <Route path="orders/:orderId" element={<OrderPage warehouseId={warehouseId} userId={me.user.id} timezone={warehouse.data?.timezone} />} />
            <Route path="orders/:orderId/edit" element={<OrderEditorPage warehouseId={warehouseId} />} />
            <Route path="adjustments" element={<AdjustmentsPage warehouseId={warehouseId} userId={me.user.id} timezone={warehouse.data?.timezone} />} />
            <Route index element={<OverviewPage warehouseId={warehouseId} warehouse={warehouse.data} />} />
            <Route path="floor-plan" element={<FloorPlanPage warehouseId={warehouseId} timezone={warehouse.data?.timezone} />} />
            <Route path="inbound" element={<InboundOrdersPage warehouseId={warehouseId} />} />
            <Route path="inbound/new" element={<InboundOrderCreatePage warehouseId={warehouseId} />} />
            <Route path="inbound/:orderId" element={<InboundOrderPage warehouseId={warehouseId} userId={me.user.id} timezone={warehouse.data?.timezone} />} />
            <Route path="tasks" element={<TasksPage warehouseId={warehouseId} />} />
            <Route path="replenishment" element={<ReplenishmentPage warehouseId={warehouseId} />} />
            <Route path="exceptions" element={<ExceptionsPage warehouseId={warehouseId} userId={me.user.id} timezone={warehouse.data?.timezone} />} />
            <Route
              path="my-tasks"
              element={
                <div className="max-w-md space-y-4">
                  <PageHeader title="My tasks" description="Work assigned to you. Start a task, then confirm what you actually did." />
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
            <Route path="audit" element={<AuditPage warehouseId={warehouseId} timezone={warehouse.data?.timezone} />} />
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
                  <h1 className="text-xl font-semibold tracking-tight">Page not found</h1>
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
