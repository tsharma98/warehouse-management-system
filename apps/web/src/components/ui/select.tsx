import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { CONTROL } from './input';

/** Native select styled like `Input`: accessible and keyboard-friendly without extra dependencies. */
export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(CONTROL, 'select-chevron truncate pr-8', className)} {...props} />;
}
