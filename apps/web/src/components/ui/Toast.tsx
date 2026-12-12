'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastInput {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastItem extends Required<Pick<ToastInput, 'title' | 'variant'>> {
  id: string;
  description?: string;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => {},
  dismissToast: () => {},
});

/**
 * Provides a non-blocking toast notification stack at the bottom-right viewport corner.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    ({ title, description, variant = 'info', durationMs = 4500 }: ToastInput) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, variant }]);
      if (durationMs > 0) {
        const timer = setTimeout(() => {
          dismissToast(id);
        }, durationMs);
        timersRef.current.set(id, timer);
      }
    },
    [dismissToast],
  );

  useEffect(() => {
    const map = timersRef.current;
    return () => {
      map.forEach((timer) => clearTimeout(timer));
      map.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toast, dismissToast }}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-label="Notifications"
          className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 w-full max-w-sm px-4 sm:px-0 pointer-events-none"
        >
          {toasts.map((item) => (
            <div
              key={item.id}
              role={item.variant === 'error' ? 'alert' : 'status'}
              className={cn(
                'pointer-events-auto flex items-start gap-2.5 rounded-xl border p-3.5 shadow-xl backdrop-blur-md text-xs animate-in slide-in-from-bottom-2 fade-in-0 duration-150 specular-card',
                item.variant === 'success' &&
                  'border-emerald-500/30 bg-card/95 text-foreground',
                item.variant === 'error' &&
                  'border-destructive/40 bg-card/95 text-foreground',
                item.variant === 'info' &&
                  'border-border bg-card/95 text-foreground',
              )}
            >
              {item.variant === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : item.variant === 'error' ? (
                <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
              ) : (
                <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              )}

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-semibold text-foreground leading-snug">
                  {item.title}
                </div>
                {item.description && (
                  <div className="text-[11px] text-muted-foreground leading-relaxed">
                    {item.description}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => dismissToast(item.id)}
                className="rounded-md p-0.5 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
