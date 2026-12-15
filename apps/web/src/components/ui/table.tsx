import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Compact data table in its own scroll container, so wide tables never break the layout. `flush`
 * drops the outer frame for a table that already sits inside a `Panel`.
 */
export function Table({ className, flush = false, ...props }: ComponentProps<'table'> & { flush?: boolean }) {
  return (
    <div className={cn('w-full relative overflow-x-auto', flush ? 'rounded-b-lg' : 'rounded-lg border bg-card shadow-[0_1px_2px_rgb(16_24_40/0.05)]')}>
      <table className={cn('w-full caption-bottom text-[0.8125rem] leading-5', className)} {...props} />
    </div>
  );
}

export function THead({ className, ...props }: ComponentProps<'thead'>) {
  return <thead className={cn('border-b bg-table-header text-left text-xs text-secondary-foreground', className)} {...props} />;
}

export function TBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0 [&>tr:hover]:bg-secondary/70', className)} {...props} />;
}

export function TR({ className, ...props }: ComponentProps<'tr'>) {
  return <tr className={cn('border-b', className)} {...props} />;
}

export function TH({ className, ...props }: ComponentProps<'th'>) {
  return <th scope="col" className={cn('h-9 whitespace-nowrap px-3 font-semibold first:pl-4 last:pr-4', className)} {...props} />;
}

export function TD({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('px-3 py-2.5 align-top first:pl-4 last:pr-4', className)} {...props} />;
}

/** Right-aligned numeric cell. */
export function NumTD({ className, ...props }: ComponentProps<'td'>) {
  return <TD className={cn('text-right tabular-nums', className)} {...props} />;
}

/** Numeric cell where zero recedes, so the quantities that exist stand out when scanning a column. */
export function QtyTD({ value, className, children }: { value: number | string; className?: string; children?: ReactNode }) {
  return (
    <NumTD className={cn(String(value) === '0' ? 'text-muted-foreground' : undefined, className)}>
      {value}
      {children}
    </NumTD>
  );
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <TR>
      <TD colSpan={colSpan} className="py-10 text-center text-muted-foreground">
        {children}
      </TD>
    </TR>
  );
}
