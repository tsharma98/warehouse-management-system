import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Plain data table; wrap in a scroll container so wide tables never break the layout. */
export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border bg-card">
      <table className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  );
}

export function THead({ className, ...props }: ComponentProps<'thead'>) {
  return <thead className={cn('border-b bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground', className)} {...props} />;
}

export function TBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

export function TR({ className, ...props }: ComponentProps<'tr'>) {
  return <tr className={cn('border-b', className)} {...props} />;
}

export function TH({ className, ...props }: ComponentProps<'th'>) {
  return <th scope="col" className={cn('h-10 whitespace-nowrap px-3 font-medium', className)} {...props} />;
}

export function TD({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('px-3 py-2 align-top', className)} {...props} />;
}

/** Right-aligned numeric cell. */
export function NumTD({ className, ...props }: ComponentProps<'td'>) {
  return <TD className={cn('text-right tabular-nums', className)} {...props} />;
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: string }) {
  return (
    <TR>
      <TD colSpan={colSpan} className="py-6 text-center text-muted-foreground">
        {children}
      </TD>
    </TR>
  );
}
