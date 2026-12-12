'use client';

import React, { Suspense, useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { getAuthErrorMessage } from '@/lib/auth-errors';
import { Button } from '@/components/ui/Button';
import { GithubOAuthButton } from '@/components/auth/GithubOAuthButton';
import { AuthCardLayout } from '@/components/auth/AuthCardLayout';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshUser } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const mappedError = getAuthErrorMessage(searchParams.get('error'));
    if (mappedError) {
      setError(mappedError);
    }
  }, [searchParams]);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Please provide both your email and password.');
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      await api.login({ email: email.trim(), password });
      await refreshUser();
      router.push('/');
    } catch (err: any) {
      setError(err?.message || 'Invalid email or password. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthCardLayout
      title="Sign in to your account"
      subtitle="OpenTelemetry APM & Autonomous Incident RCA"
      error={error}
      footer={
        <>
          Don&apos;t have an account?{' '}
          <Link
            href="/register"
            className="text-primary hover:underline font-medium transition-colors"
          >
            Create free account
          </Link>
        </>
      }
      bottomMeta={
        <div className="mt-8 flex items-center gap-2 text-[11px] text-muted-foreground font-sans">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>HttpOnly JWT Sessions</span>
          <span aria-hidden="true">•</span>
          <span>Encrypted Workspace Isolation</span>
        </div>
      }
    >
      {/* Prominent GitHub OAuth Action */}
      <GithubOAuthButton
        disabled={isLoading}
        onRedirectStart={() => setError(null)}
      />

      {/* Visual Separator */}
      <div className="relative my-5">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border/60" />
        </div>
        <div className="relative flex justify-center text-[11px] uppercase tracking-wider text-muted-foreground">
          <span className="bg-card px-2.5">or sign in with email</span>
        </div>
      </div>

      {/* Email & Password Form */}
      <form onSubmit={handleEmailSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor="login-email"
            className="block text-xs font-medium text-foreground mb-1.5"
          >
            Email address
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="you@company.com"
              disabled={isLoading}
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-border/80 bg-background/50 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-foreground"
            >
              Password
            </label>
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="••••••••"
              disabled={isLoading}
              className="w-full h-9 pl-9 pr-9 rounded-lg border border-border/80 bg-background/50 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground transition-colors"
              tabIndex={-1}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          size="md"
          isLoading={isLoading}
          className="w-full h-9 text-xs font-semibold mt-2 gap-2"
        >
          <span>Sign In with Email</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </form>
    </AuthCardLayout>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <LoginForm />
    </Suspense>
  );
}
