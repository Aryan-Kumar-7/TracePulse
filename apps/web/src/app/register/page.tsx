'use client';

import React, { Suspense, useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, Lock, Mail, ShieldCheck, User, Zap } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { getAuthErrorMessage } from '@/lib/auth-errors';
import { Button } from '@/components/ui/Button';
import { GithubOAuthButton } from '@/components/auth/GithubOAuthButton';
import { AuthCardLayout } from '@/components/auth/AuthCardLayout';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshUser } = useAuth();

  const [name, setName] = useState('');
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
      setError('Email and password are required.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      await api.register({
        email: email.trim(),
        password,
        name: name.trim() || undefined,
      });
      await refreshUser();
      router.push('/');
    } catch (err: any) {
      setError(
        err?.message || 'Registration failed. An account with this email may already exist.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthCardLayout
      title="Create your free account"
      subtitle="Auto-provisions a personal project and OTel ingestion key instantly"
      error={error}
      footer={
        <>
          Already have an account?{' '}
          <Link
            href="/login"
            className="text-primary hover:underline font-medium transition-colors"
          >
            Sign in
          </Link>
        </>
      }
      bottomMeta={
        <div className="mt-8 flex items-center gap-2.5 text-[11px] text-muted-foreground font-sans">
          <span className="flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            Instant Setup
          </span>
          <span aria-hidden="true">•</span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Free &amp; Open-Source
          </span>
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
          <span className="bg-card px-2.5">or register with email</span>
        </div>
      </div>

      {/* Email Registration Form */}
      <form onSubmit={handleEmailSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor="register-name"
            className="block text-xs font-medium text-foreground mb-1.5"
          >
            Full Name <span className="text-muted-foreground font-normal">(optional)</span>
          </label>
          <div className="relative">
            <User className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <input
              id="register-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ada Lovelace"
              disabled={isLoading}
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-border/80 bg-background/50 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="register-email"
            className="block text-xs font-medium text-foreground mb-1.5"
          >
            Work Email
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <input
              id="register-email"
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
          <label
            htmlFor="register-password"
            className="block text-xs font-medium text-foreground mb-1.5"
          >
            Password <span className="text-muted-foreground font-normal">(min 6 chars)</span>
          </label>
          <div className="relative">
            <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <input
              id="register-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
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
          <span>Create Account</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </form>
    </AuthCardLayout>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <RegisterForm />
    </Suspense>
  );
}
