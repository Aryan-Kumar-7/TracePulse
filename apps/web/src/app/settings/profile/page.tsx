'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderGit2,
  Github,
  Key,
  Layers,
  Save,
  Shield,
  ShieldCheck,
  User as UserIcon,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';

function ProfileContent() {
  const { user, refreshUser } = useAuth();

  const [name, setName] = useState(user?.name || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [githubLinkToken, setGithubLinkToken] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLinkingGithub, setIsLinkingGithub] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setAvatarUrl(user.avatarUrl || '');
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
    if (!githubLinkToken.trim()) return;

    try {
      setIsLinkingGithub(true);
      setMessage(null);
      await api.linkGithubToken(githubLinkToken.trim());
      await refreshUser();
      setGithubLinkToken('');
      setMessage({ type: 'success', text: 'GitHub identity verified and linked successfully.' });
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
    try {
      setIsSaving(true);
      setMessage(null);
      await api.updateProfile({
        name: name.trim() || undefined,
        avatarUrl: avatarUrl.trim() || undefined,
      });
      await refreshUser();
      setMessage({ type: 'success', text: 'Profile updated successfully.' });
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
          className={`p-3.5 text-xs rounded-xl border flex items-center gap-2 ${
            message.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-500'
          }`}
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
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={name || 'Avatar'}
              className="h-16 w-16 rounded-full border-2 border-border object-cover bg-secondary shrink-0"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src =
                  'https://avatars.githubusercontent.com/u/9919?v=4';
              }}
            />
          ) : (
            <div className="h-16 w-16 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-bold text-lg flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}

          <div>
            <h2 className="text-base font-semibold text-foreground">
              {user?.name || user?.email?.split('@')[0]}
            </h2>
            <div className="text-xs text-muted-foreground">{user?.email}</div>
            <div className="mt-1 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold">
                <Shield className="h-2.5 w-2.5" />
                {user?.role || 'ADMIN'}
              </span>
              <span className="text-[11px] text-muted-foreground font-mono">
                Member since {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}
              </span>
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-muted-foreground mb-1">Display Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ada Lovelace"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block text-muted-foreground mb-1">Email Address</label>
              <input
                type="email"
                disabled
                value={user?.email || ''}
                className="w-full h-9 px-3 rounded-lg border border-border bg-muted/40 text-xs text-muted-foreground cursor-not-allowed"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-muted-foreground mb-1">
              Avatar Image URL <span className="font-normal">(custom URL or GitHub avatar)</span>
            </label>
            <input
              type="url"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://github.com/username.png"
              className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label className="block text-xs text-muted-foreground mb-1">User ID (UUID)</label>
            <div className="flex items-center gap-2">
              <input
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
            <Button type="submit" size="sm" isLoading={isSaving} leftIcon={<Save className="h-3.5 w-3.5" />}>
              Save Profile
            </Button>
          </div>
        </form>
      </Card>

      {/* Connected GitHub Account Card */}
      <Card className="p-6 border-border/80 bg-card/60 backdrop-blur-md specular-card space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Github className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Connected GitHub Identity
            </h2>
          </div>
        </div>

        {user?.githubId ? (
          <div className="p-3.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs text-emerald-600 dark:text-emerald-400 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4" />
              <div>
                <span className="font-mono font-medium">
                  GitHub ID #{user.githubId}
                </span>{' '}
                verified & connected
              </div>
            </div>
            <a
              href={`https://github.com`}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
            >
              Verified Identity <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        ) : (
          <form onSubmit={handleLinkGithub} className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Verify your GitHub identity with your Personal Access Token directly through GitHub&apos;s API.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={githubLinkToken}
                onChange={(e) => setGithubLinkToken(e.target.value)}
                placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                required
                className="flex-1 h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <Button
                type="submit"
                size="sm"
                isLoading={isLinkingGithub}
                leftIcon={<Github className="h-3.5 w-3.5" />}
              >
                Verify & Link
              </Button>
            </div>
            <div className="text-[10px] text-muted-foreground">
              <a
                href="https://github.com/settings/tokens/new?scopes=read:user,user:email&description=TracePulse%20APM"
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline flex items-center gap-0.5"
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
