'use client';

import React, { Suspense, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Github,
  Save,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

function ProfileContent() {
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();

  const [name, setName] = useState(user?.name || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [githubLinkToken, setGithubLinkToken] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLinkingGithub, setIsLinkingGithub] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setAvatarUrl(user.avatarUrl || '');
      setAvatarLoadError(false);
    }
  }, [user]);

  const handleCopyId = () => {
    if (!user?.id) return;
    navigator.clipboard.writeText(user.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleLinkGithub = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = githubLinkToken.trim();
    if (!token) {
      setMessage({ type: 'error', text: 'Please enter a GitHub Personal Access Token.' });
      return;
    }

    try {
      setIsLinkingGithub(true);
      setMessage(null);
      await api.linkGithubToken(token);
      await refreshUser();
      setGithubLinkToken('');
      setMessage({ type: 'success', text: 'GitHub identity verified and linked successfully.' });
      toast({ variant: 'success', title: 'GitHub identity linked' });
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Failed to verify GitHub token. Please verify your token on GitHub.',
      });
    } finally {
      setIsLinkingGithub(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedAvatar = avatarUrl.trim();
    if (trimmedAvatar && !/^https?:\/\/.+/i.test(trimmedAvatar)) {
      setMessage({
        type: 'error',
        text: 'Avatar URL must start with http:// or https://.',
      });
      return;
    }

    try {
      setIsSaving(true);
      setMessage(null);
      await api.updateProfile({
        name: name.trim() || undefined,
        avatarUrl: trimmedAvatar || undefined,
      });
      await refreshUser();
      setMessage({ type: 'success', text: 'Profile updated successfully.' });
      toast({ variant: 'success', title: 'Profile saved' });
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to update profile.' });
    } finally {
      setIsSaving(false);
    }
  };

  const initials =
    user?.name
      ?.split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) ||
    user?.email?.slice(0, 2).toUpperCase() ||
    'TP';

  return (
    <div className="p-5 sm:p-7 max-w-4xl mx-auto space-y-7">
      {/* Page Header */}
      <div className="pb-4 border-b border-border/60">
        <h1 className="text-xl font-bold tracking-tight text-foreground font-sans">
          My Account Profile
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Manage your personal details, role permissions, and connected accounts.
        </p>
      </div>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={cn(
            'p-3.5 text-xs rounded-xl border flex items-center gap-2',
            message.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              : 'border-destructive/30 bg-destructive/10 text-destructive',
          )}
        >
          {message.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* Profile Form Card */}
      <Card className="p-6 border-border/80 bg-card/60 backdrop-blur-md specular-card space-y-5">
        <div className="flex items-center gap-4 pb-4 border-b border-border/60">
          {avatarUrl && !avatarLoadError ? (
            <img
              src={avatarUrl}
              alt={name || 'Avatar'}
              className="h-16 w-16 rounded-full border-2 border-border object-cover bg-secondary shrink-0"
              onError={() => setAvatarLoadError(true)}
            />
          ) : (
            <div className="h-16 w-16 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-bold text-lg flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}

          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground truncate">
              {user?.name || user?.email?.split('@')[0]}
            </h2>
            <div className="text-xs text-muted-foreground break-all">{user?.email}</div>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 rounded bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold">
                <Shield className="h-2.5 w-2.5" />
                {user?.role || 'ADMIN'}
              </span>
              <span className="text-[11px] text-muted-foreground font-mono">
                Member since {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}
              </span>
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label
                htmlFor="profile-name"
                className="block text-muted-foreground mb-1"
              >
                Display Name
              </label>
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ada Lovelace"
                disabled={isSaving}
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label
                htmlFor="profile-email"
                className="block text-muted-foreground mb-1"
              >
                Email Address
              </label>
              <input
                id="profile-email"
                type="email"
                disabled
                value={user?.email || ''}
                className="w-full h-9 px-3 rounded-lg border border-border bg-muted/40 text-xs text-muted-foreground cursor-not-allowed"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-avatar"
              className="block text-xs text-muted-foreground mb-1"
            >
              Avatar Image URL{' '}
              <span className="font-normal">(custom URL or GitHub avatar)</span>
            </label>
            <input
              id="profile-avatar"
              type="url"
              value={avatarUrl}
              onChange={(e) => {
                setAvatarUrl(e.target.value);
                setAvatarLoadError(false);
                if (message) setMessage(null);
              }}
              placeholder="https://github.com/username.png"
              disabled={isSaving}
              className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label
              htmlFor="profile-user-id"
              className="block text-xs text-muted-foreground mb-1"
            >
              User ID (UUID)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="profile-user-id"
                type="text"
                readOnly
                value={user?.id || ''}
                className="w-full h-9 px-3 rounded-lg border border-border bg-muted/40 font-mono text-xs text-foreground focus:outline-none select-all"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyId}
                leftIcon={copiedId ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              >
                {copiedId ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <Button
              type="submit"
              size="sm"
              isLoading={isSaving}
              leftIcon={<Save className="h-3.5 w-3.5" />}
            >
              Save Profile
            </Button>
          </div>
        </form>
      </Card>

      {/* Connected GitHub Account Card */}
      <Card className="p-6 border-border/80 bg-card/60 backdrop-blur-md specular-card space-y-4">
        <div className="flex items-center gap-2">
          <Github className="h-4 w-4 text-primary" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Connected GitHub Identity
          </h2>
        </div>

        {user?.githubId ? (
          <div className="p-3.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <div>
                <span className="font-mono font-medium">GitHub ID #{user.githubId}</span> verified
                &amp; connected
              </div>
            </div>
            <a
              href="https://github.com"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1 shrink-0"
            >
              Verified Identity <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        ) : (
          <form onSubmit={handleLinkGithub} noValidate className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Verify your GitHub identity with your Personal Access Token directly through
              GitHub&apos;s API.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="password"
                value={githubLinkToken}
                onChange={(e) => {
                  setGithubLinkToken(e.target.value);
                  if (message) setMessage(null);
                }}
                placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                disabled={isLinkingGithub}
                className="w-full sm:flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <Button
                type="submit"
                size="sm"
                isLoading={isLinkingGithub}
                disabled={!githubLinkToken.trim()}
                leftIcon={<Github className="h-3.5 w-3.5" />}
              >
                Verify &amp; Link
              </Button>
            </div>
            <div className="text-[10px] text-muted-foreground">
              <a
                href="https://github.com/settings/tokens/new?scopes=read:user,user:email&description=TracePulse%20APM"
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline inline-flex items-center gap-0.5"
              >
                <span>Generate free GitHub token (read:user scope) ↗</span>
              </a>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs">Loading profile...</div>}>
      <ProfileContent />
    </Suspense>
  );
}
