'use client';

import React, { useEffect, useState } from 'react';
import { Github } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

export interface GithubOAuthButtonProps {
  disabled?: boolean;
  className?: string;
  onRedirectStart?: () => void;
}

export function GithubOAuthButton({
  disabled = false,
  className,
  onRedirectStart,
}: GithubOAuthButtonProps) {
  const [isRedirecting, setIsRedirecting] = useState(false);

  // Reset loading state if the user navigates back via browser bfcache
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setIsRedirecting(false);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const handleClick = () => {
    if (disabled || isRedirecting) return;
    setIsRedirecting(true);
    onRedirectStart?.();
    window.location.assign(api.getGithubOAuthUrl());
  };

  return (
    <Button
      type="button"
      variant="secondary"
      size="lg"
      disabled={disabled || isRedirecting}
      isLoading={isRedirecting}
      onClick={handleClick}
      aria-busy={isRedirecting}
      leftIcon={<Github className="h-4 w-4 text-foreground shrink-0" />}
      className={cn(
        'w-full h-10 rounded-xl border border-border/80 bg-secondary/80 text-xs font-semibold text-foreground hover:bg-secondary hover:border-slate-300 dark:hover:border-white/20 shadow-xs gap-2.5',
        className,
      )}
    >
      <span>{isRedirecting ? 'Redirecting to GitHub...' : 'Continue with GitHub'}</span>
    </Button>
  );
}
