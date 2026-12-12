'use client';

import React from 'react';
import Link from 'next/link';
import { Activity, AlertCircle, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import { Button } from '@/components/ui/Button';

interface AuthCardLayoutProps {
  title: string;
  subtitle: string;
  error?: string | null;
  footer?: React.ReactNode;
  bottomMeta?: React.ReactNode;
  children: React.ReactNode;
}

export function AuthCardLayout({
  title,
  subtitle,
  error,
  footer,
  bottomMeta,
  children,
}: AuthCardLayoutProps) {
  const { theme, toggleTheme, mounted } = useTheme();

  return (
    <div className="relative min-h-screen flex flex-col items-center justify-center bg-background px-4 py-12 selection:bg-primary/20 overflow-hidden">
      {/* Top-right Theme Toggle */}
      <div className="absolute top-4 right-4 z-10">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          title={
            mounted
              ? `Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`
              : 'Toggle theme'
          }
          className="h-8 w-8 text-muted-foreground hover:text-foreground"
        >
          {mounted && theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 text-amber-400" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-foreground/80" />
          )}
        </Button>
      </div>

      {/* Ambient background glows */}
      <div className="absolute top-1/4 -left-32 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 -right-32 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* Brand Header */}
      <div className="mb-8 flex flex-col items-center text-center">
        <Link href="/" className="flex items-center gap-2.5 mb-3 group select-none">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 shadow-md shadow-blue-500/25 border border-primary/20 group-hover:scale-105 transition-transform">
            <Activity className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight text-foreground font-sans">
            TracePulse
          </span>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary border border-primary/20 font-mono">
            OTel
          </span>
        </Link>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        <p className="text-xs text-muted-foreground mt-1 max-w-md text-balance">
          {subtitle}
        </p>
      </div>

      {/* Card Container */}
      <div className="w-full max-w-sm rounded-2xl border border-border/80 bg-card/85 p-6 shadow-2xl backdrop-blur-xl specular-card">
        {error && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        {children}

        {footer && (
          <div className="mt-6 text-center text-xs text-muted-foreground">
            {footer}
          </div>
        )}
      </div>

      {bottomMeta}
    </div>
  );
}
