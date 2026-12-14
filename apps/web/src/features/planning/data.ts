import { planningReportSchema } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { warehouseKey, warehousePath } from '../setup/data';

/**
 * The planning report from real history, for views that only show it. Own cache key: the planning
 * form must load its settings version fresh, not from here.
 */
export function useOverviewPlanning(warehouseId: string) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'overview-planning'],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/planning/report?historySource=REAL`, { schema: planningReportSchema }),
  });
}
