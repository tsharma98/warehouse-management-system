import type { ComponentProps } from 'react';
import { Select } from '@/components/ui/select';
import { useAssignees } from './data';

/** Everyone in the warehouse who can be given a task, or nobody yet. */
export function AssigneeSelect({ warehouseId, value, onValueChange, emptyLabel = 'Unassigned', ...props }: Omit<ComponentProps<typeof Select>, 'value' | 'onChange' | 'children'> & { warehouseId: string; value: string; onValueChange: (userId: string) => void; emptyLabel?: string }) {
  const assignees = useAssignees(warehouseId);
  return (
    <Select value={value} onChange={(event) => onValueChange(event.target.value)} {...props}>
      <option value="">{emptyLabel}</option>
      {assignees.data?.items.map((person) => (
        <option key={person.userId} value={person.userId}>
          {person.displayName}
          {person.role === 'MANAGER' ? ' (manager)' : ''}
        </option>
      ))}
    </Select>
  );
}
