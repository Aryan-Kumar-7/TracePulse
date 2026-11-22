import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap rounded-lg text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 select-none active:scale-[0.98]',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-sm shadow-blue-500/25 hover:bg-primary/90 border border-blue-400/20',
        primary:
          'bg-primary text-primary-foreground shadow-sm shadow-blue-500/25 hover:bg-primary/90 border border-blue-400/20',
        destructive:
          'bg-destructive/15 text-destructive border border-destructive/30 hover:bg-destructive/25 shadow-sm shadow-destructive/10',
        danger:
          'bg-destructive/15 text-destructive border border-destructive/30 hover:bg-destructive/25 shadow-sm shadow-destructive/10',
        outline:
          'border border-border bg-card/60 hover:bg-accent hover:text-accent-foreground text-foreground/80 shadow-xs backdrop-blur-xs',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border/60 shadow-xs',
        ghost:
          'hover:bg-accent hover:text-accent-foreground text-muted-foreground hover:text-foreground',
        link:
          'text-primary underline-offset-4 hover:underline',
        telemetry:
          'bg-card text-foreground border border-border hover:border-slate-300 dark:hover:border-white/[0.18] hover:bg-accent/50 shadow-xs specular-card-subtle',
      },
      size: {
        default: 'h-8 px-3 py-1.5',
        xs: 'h-6 px-2 text-[11px] rounded-md gap-1',
        sm: 'h-7 px-2.5 text-xs rounded-md gap-1.5',
        md: 'h-8 px-3.5 py-1.5 text-xs rounded-lg gap-2',
        lg: 'h-10 px-4 text-sm rounded-lg gap-2',
        icon: 'h-8 w-8 p-0',
        'icon-sm': 'h-7 w-7 p-0',
        'icon-xs': 'h-6 w-6 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      isLoading = false,
      leftIcon,
      rightIcon,
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    if (asChild) {
      return (
        <Slot
          className={cn(buttonVariants({ variant, size, className }))}
          ref={ref}
          {...props}
        >
          {children}
        </Slot>
      );
    }

    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || isLoading}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-current shrink-0" />
        ) : (
          leftIcon
        )}
        {children}
        {!isLoading && rightIcon}
      </button>
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
export default Button;
