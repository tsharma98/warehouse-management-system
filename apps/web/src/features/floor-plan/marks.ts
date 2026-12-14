import type { Location, Task, WarehouseException } from '@wms/contracts';

/** Places a task touches. Packing and dispatch tasks record no place. */
export const taskPlaces = (task: Pick<Task, 'source' | 'destination'>): string[] => [...new Set([task.source?.locationId, task.destination?.locationId].filter((id) => id !== undefined))];

export function tasksByPlace(tasks: Task[]): { at: Map<string, Task[]>; elsewhere: Task[] } {
  const at = new Map<string, Task[]>();
  const elsewhere: Task[] = [];
  for (const task of tasks) {
    const places = taskPlaces(task);
    if (places.length === 0) elsewhere.push(task);
    for (const place of places) at.set(place, [...(at.get(place) ?? []), task]);
  }
  return { at, elsewhere };
}

/** An exception's place: recorded itself, or that of its goods or of its task. */
export function exceptionsByPlace(exceptions: WarehouseException[], locations: Pick<Location, 'id' | 'code'>[], tasks: Task[]): { at: Map<string, WarehouseException[]>; elsewhere: WarehouseException[] } {
  const idByCode = new Map(locations.map((location) => [location.code, location.id]));
  const at = new Map<string, WarehouseException[]>();
  const elsewhere: WarehouseException[] = [];
  for (const exception of exceptions) {
    const task = tasks.find((candidate) => candidate.id === exception.task?.id);
    const goods = exception.balance ? idByCode.get(exception.balance.locationCode) : undefined;
    const places = exception.location ? [exception.location.id] : goods ? [goods] : task ? taskPlaces(task) : [];
    if (places.length === 0) elsewhere.push(exception);
    for (const place of places) at.set(place, [...(at.get(place) ?? []), exception]);
  }
  return { at, elsewhere };
}
