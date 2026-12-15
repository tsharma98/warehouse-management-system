import { cn } from '@/lib/utils';
import { Icon } from './icons';

/** Product mark and name. */
export function Brand({ subtitle, inverse = false }: { subtitle?: string; inverse?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Icon name="box" className="size-4.5" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className={cn('block text-sm font-semibold tracking-tight', inverse ? 'text-sidebar-brand' : 'text-foreground')}>WMS</span>
        {subtitle ? <span className={cn('block truncate text-xs', inverse ? 'text-sidebar-muted' : 'text-muted-foreground')}>{subtitle}</span> : null}
      </span>
    </div>
  );
}
