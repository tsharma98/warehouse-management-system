import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Shared look of text inputs and selects. Phones get a larger target and 16px text (no zoom on focus). */
export const CONTROL =
  'flex h-11 w-full rounded-md border border-input bg-card px-3 text-base shadow-xs transition-colors placeholder:text-muted-foreground/80 hover:border-secondary-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive sm:h-9 sm:text-sm';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(CONTROL, className)} {...props} />;
}
