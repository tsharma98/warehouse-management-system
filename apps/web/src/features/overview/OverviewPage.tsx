import { inventorySummarySchema, orderListSchema, planningReportSchema, type WarehouseResponse } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ErrorMessage, Loading, PageHeader } from '@/components/page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiRequest } from '@/lib/api';
import { Recommendations } from '../planning/Recommendations';
import { warehouseKey, warehousePath } from '../setup/data';
import { useExceptions, useTasks } from '../tasks/data';

const ONE = { limit: 1, offset: 0 };

/** What needs a manager's attention now: live counts that link to the screen where each is handled. */
export function OverviewPage({ warehouseId, warehouse }: { warehouseId: string; warehouse: WarehouseResponse | undefined }) {
  const root = warehousePath(warehouseId);
  const key = warehouseKey(warehouseId);
  const exceptions = useExceptions(warehouseId, { status: 'OPEN', ...ONE });
  const active = useTasks(warehouseId, { status: 'ACTIVE', ...ONE });
  const waiting = useTasks(warehouseId, { status: 'EXCEPTION', ...ONE });
  const orders = useQuery({ queryKey: [...key, 'orders'], queryFn: () => apiRequest(`${root}/orders`, { schema: orderListSchema }) });
  const stock = useQuery({ queryKey: [...key, 'inventory', 'summary'], queryFn: () => apiRequest(`${root}/inventory/summary`, { schema: inventorySummarySchema }) });
  // Own cache key: the planning form must load its settings version fresh, not from this view.
  const planning = useQuery({ queryKey: [...key, 'overview-planning'], queryFn: () => apiRequest(`${root}/planning/report?historySource=REAL`, { schema: planningReportSchema }) });

  const openOrders = orders.data?.items.filter((order) => !['CANCELLED', 'DISPATCHED'].includes(order.lifecycle));
  const total = (pick: (sku: NonNullable<typeof stock.data>['skus'][number]) => number | string) =>
    stock.data?.skus.reduce((sum, sku) => sum + BigInt(pick(sku)), 0n).toString();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manager workspace"
        description={warehouse ? `${warehouse.name} · ${warehouse.timezone} · amounts in ${warehouse.currency}` : undefined}
      />
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Figure label="Open exceptions" to="/manager/exceptions" query={exceptions} value={exceptions.data?.page.total} attention />
        <Figure label="Orders on hold" to="/manager/orders" query={orders} value={openOrders?.filter((order) => order.holdReason).length} note={openOrders ? `of ${openOrders.length} open orders` : undefined} attention />
        <Figure label="Tasks waiting for a manager" to="/manager/tasks" query={waiting} value={waiting.data?.page.total} note={active.data ? `of ${active.data.page.total} active tasks` : undefined} attention />
        <Figure label="Units in the warehouse" to="/manager/inventory" query={stock} value={total((sku) => sku.physical)} />
        <Figure label="Units available to reserve" to="/manager/inventory" query={stock} value={total((sku) => sku.available)} />
        <Figure label="Reserved units without stock" to="/manager/orders" query={stock} value={total((sku) => sku.deficit)} attention />
      </dl>
      <Card>
        <CardHeader>
          <CardTitle>Recommendations</CardTitle>
        </CardHeader>
        <CardContent>
          {planning.isPending ? <Loading /> : null}
          {planning.isError ? <ErrorMessage error={planning.error} onRetry={() => void planning.refetch()} /> : null}
          {planning.data ? <Recommendations items={planning.data.recommendations} limit={5} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}

function Figure({ label, to, query, value, note, attention = false }: { label: string; to: string; query: { isError: boolean }; value: number | string | undefined; note?: ReactNode; attention?: boolean }) {
  const raised = attention && value !== undefined && String(value) !== '0';
  return (
    <div className={`rounded-lg border p-4 ${raised ? 'border-amber-400 bg-amber-50' : 'bg-card'}`}>
      <dt className="text-sm text-muted-foreground">
        <Link to={to} className="underline-offset-4 hover:underline">
          {label}
        </Link>
      </dt>
      <dd>
        <span className="text-2xl font-semibold tabular-nums">{query.isError ? 'Unavailable' : (value ?? '…')}</span>
        {note ? <span className="ml-2 text-sm text-muted-foreground">{note}</span> : null}
      </dd>
    </div>
  );
}
