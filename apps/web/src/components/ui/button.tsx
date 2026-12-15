import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-xs hover:bg-primary-hover active:bg-primary-active',
        outline: 'border border-control-border bg-card text-foreground shadow-xs hover:border-input hover:bg-secondary active:bg-neutral-subtle',
        ghost: 'text-secondary-foreground hover:bg-secondary hover:text-foreground',
        /** Irreversible or destructive actions: cancel, remove, close short. */
        danger: 'border border-error/40 bg-card text-error shadow-xs hover:bg-error-subtle',
        dangerSolid: 'bg-destructive text-white shadow-xs hover:bg-destructive/90',
      },
      size: {
        default: 'h-11 px-4 sm:h-9 sm:px-3.5',
        sm: 'h-9 px-3 sm:h-8 sm:px-2.5 sm:text-[0.8125rem]',
        lg: 'h-13 px-6 text-base',
        icon: 'size-11 sm:size-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button';
  return <Component className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
