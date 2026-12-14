import type { KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

/** Tabs with the standard keyboard pattern: arrow keys, Home and End move and select. */
export function Tabs<T extends string>({ label, items, value, onChange, idPrefix }: { label: string; items: readonly TabItem<T>[]; value: T; onChange: (value: T) => void; /** Links tabs to panels named `panel-<id>`. */ idPrefix?: string }) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = items.findIndex((item) => item.id === value);
    const next = { ArrowRight: (index + 1) % items.length, ArrowLeft: (index - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChange(items[next]!.id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();
  }
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex min-w-0 gap-1 overflow-x-auto border-b">
      {items.map((item) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={idPrefix !== undefined ? `tab-${idPrefix}${item.id}` : undefined}
            aria-selected={selected}
            aria-controls={selected && idPrefix !== undefined ? `panel-${idPrefix}${item.id}` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={cn(
              'flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              selected ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
            {item.count === undefined ? null : <span className={cn('rounded-full px-1.5 text-xs tabular-nums', selected ? 'bg-primary/10 text-primary' : 'bg-secondary')}>{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
