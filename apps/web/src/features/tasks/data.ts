import {
  assigneeListSchema,
  exceptionListSchema,
  taskListSchema,
  taskSchema,
  type StockCondition,
  type Task,
  type TaskStatus,
  type TaskType,
} from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { queryString, warehouseKey, warehousePath } from '../setup/data';

export interface TaskFilters {
  status?: TaskStatus | 'ACTIVE';
  type?: TaskType;
  assigneeUserId?: string;
  mine?: boolean;
  inboundOrderId?: string;
  limit: number;
  offset: number;
}

export function useTasks(warehouseId: string, filters: TaskFilters, options: { refetchInterval?: number } = {}) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'tasks', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/tasks${queryString({ ...filters })}`, { schema: taskListSchema }),
    placeholderData: keepPreviousData,
    refetchInterval: options.refetchInterval,
  });
}

export function useTask(warehouseId: string, taskId: string | undefined) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'task', taskId],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/tasks/${taskId}`, { schema: taskSchema }),
    enabled: Boolean(taskId),
  });
}

export function useAssignees(warehouseId: string) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'assignees'],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/tasks/assignees`, { schema: assigneeListSchema }),
    staleTime: 60_000,
  });
}

export interface ExceptionFilters {
  status?: 'OPEN' | 'RESOLVED';
  type?: string;
  inboundOrderId?: string;
  limit: number;
  offset: number;
}

export function useExceptions(warehouseId: string, filters: ExceptionFilters) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'exceptions', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/exceptions${queryString({ ...filters })}`, { schema: exceptionListSchema }),
    placeholderData: keepPreviousData,
  });
}

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  RECEIPT: 'Receive',
  QC: 'Inspect (QC)',
  PUTAWAY: 'Put away',
  PICK: 'Pick',
  PACK: 'Pack',
  STAGE: 'Stage',
  DISPATCH: 'Dispatch',
  RECOVERY: 'Recover',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  OPEN: 'Not started',
  IN_PROGRESS: 'In progress',
  EXCEPTION: 'Waiting for manager',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const taskStatusTone = (status: TaskStatus): 'neutral' | 'good' | 'warn' | 'bad' =>
  status === 'COMPLETED' ? 'good' : status === 'EXCEPTION' ? 'warn' : status === 'CANCELLED' ? 'bad' : 'neutral';

export const CONDITION_LABELS: Record<StockCondition, string> = {
  PENDING_QC: 'Pending QC',
  ACCEPTED: 'Accepted',
  QC_HOLD: 'QC hold',
  REJECTED: 'Rejected',
  DAMAGED: 'Damaged',
  RESTRICTED: 'Restricted',
};

export const EXCEPTION_TYPE_LABELS: Record<string, string> = {
  TASK_DISCREPANCY: 'Task discrepancy',
  UNEXPECTED_GOODS: 'Unexpected goods',
  UNIDENTIFIED_GOODS: 'Unidentified goods',
  ADJUSTMENT_RECONCILIATION: 'Adjustment needs a count',
  ACTUAL_DEPARTURE_UNRESOLVED: 'Unresolved departure',
};

/** "RCV-1 → C-1" style route of a task, as far as it is known. */
export function taskRoute(task: Task): string {
  const from = task.source?.locationCode;
  const to = task.destination?.locationCode;
  if (from && to) return `${from} → ${to}`;
  return from ?? to ?? '—';
}

export function formatDateTime(iso: string | null, timezone?: string): string {
  if (iso === null) return '—';
  return new Date(iso).toLocaleString(undefined, { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' });
}
