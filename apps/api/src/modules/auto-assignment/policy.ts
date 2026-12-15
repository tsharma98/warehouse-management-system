/** Queue priority is existing creation order; there is no stored task-priority field. */
export function compareQueue(a: { createdAt: Date; id: string }, b: { createdAt: Date; id: string }): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || compareId(a.id, b.id);
}
const compareId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** Eligibility is resolved before ranking. Callers increment the selected workload per task. */
export function selectWorker<T extends { userId: string; workload: number }>(eligible: readonly T[]): T | undefined {
  return eligible.reduce<T | undefined>((best, member) => !best || member.workload < best.workload ||
    (member.workload === best.workload && compareId(member.userId, best.userId) < 0) ? member : best, undefined);
}
