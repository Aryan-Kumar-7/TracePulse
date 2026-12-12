'use client';

import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  leftIcon?: React.ReactNode;
  wrapperClassName?: string;
}

/**
 * Vertically centered custom-styled native <select> with consistent cross-browser chevron.
 */
const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, wrapperClassName, leftIcon, children, ...props }, ref) => {
    return (
      <div className={cn('relative inline-flex items-center', wrapperClassName)}>
        {leftIcon && (
          <span className="pointer-events-none absolute left-2.5 z-10 flex items-center text-muted-foreground">
            {leftIcon}
          </span>
        )}
        <select
          ref={ref}
          className={cn(
            'w-full appearance-none [-webkit-appearance:none] [-moz-appearance:none] bg-none rounded-lg border border-border bg-card text-foreground text-xs py-1.5 leading-tight focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer transition-colors truncate',
            leftIcon ? 'pl-8 pr-8' : 'pl-3 pr-8',
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground shrink-0"
        />
      </div>
    );
  },
);
Select.displayName = 'Select';

export { Select };
