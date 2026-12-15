import {
  assigneeListSchema,
  exceptionListSchema,
  taskListSchema,
  taskSchema,
  type Task,
  type TaskStatus,
  type TaskType,
} from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { IconName } from '@/components/icons';
import type { Tone } from '@/components/tone';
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
  REPLENISHMENT: 'Replenish',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  OPEN: 'Not started',
  IN_PROGRESS: 'In progress',
  EXCEPTION: 'Waiting for manager',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const taskStatusTone = (status: TaskStatus): Tone => (status === 'COMPLETED' ? 'good' : status === 'EXCEPTION' ? 'warn' : status === 'IN_PROGRESS' ? 'info' : 'neutral');

export const TASK_TYPE_ICONS: Record<TaskType, IconName> = {
  RECEIPT: 'inbound',
  QC: 'inspect',
  PUTAWAY: 'putaway',
  PICK: 'pick',
  PACK: 'pack',
  STAGE: 'stage',
  DISPATCH: 'truck',
  RECOVERY: 'recover',
  REPLENISHMENT: 'replenish',
};

export const EXCEPTION_TYPE_LABELS: Record<string, string> = {
  TASK_DISCREPANCY: 'Task discrepancy',
  UNEXPECTED_GOODS: 'Unexpected goods',
  UNIDENTIFIED_GOODS: 'Unidentified goods',
  ADJUSTMENT_RECONCILIATION: 'Adjustment needs a count',
  ACTUAL_DEPARTURE_UNRESOLVED: 'Unresolved departure',
};

export const RESOLUTION_LABELS: Record<string, string> = {
  RESUME: 'Task resumed',
  ACKNOWLEDGED: 'Acknowledged',
  REMOVED: 'Goods removed',
  ALL_UNITS_RECONCILED: 'Every unit identified or removed',
  VERIFIED_NO_MOVEMENT: 'Verified: nothing moved unrecorded',
  ACTUAL_COMPLETE_DEPARTURE: 'Verified complete departure recorded',
  CLOSE_SHORT: 'Remainder closed short',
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
