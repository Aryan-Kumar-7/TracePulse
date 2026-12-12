'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Github,
  RefreshCw,
  Shield,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

function UsersManagementContent() {
  const { user: currentUser, isLoading: authLoading, isAuthenticated } = useAuth();
  const { toast } = useToast();

  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);

  // Invite modal state
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'MEMBER' | 'VIEWER'>('MEMBER');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [isInviting, setIsInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState<any | null>(null);

  const fetchUsers = useCallback(async () => {
    if (authLoading || !isAuthenticated) return;
    try {
      setIsLoading(true);
      setError(null);
      const res = await api.getUsers();
      setUsers(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load team users.');
    } finally {
      setIsLoading(false);
    }
  }, [authLoading, isAuthenticated]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      setUpdatingUserId(userId);
      setError(null);
      await api.updateUserRole(userId, newRole);
      toast({ variant: 'success', title: `Updated member role to ${newRole}` });
      await fetchUsers();
    } catch (err: any) {
      setError(err?.message || 'Failed to update user role.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const openInviteModal = () => {
    setInviteResult(null);
    setInviteEmail('');
    setInviteName('');
    setInviteRole('MEMBER');
    setInviteError(null);
    setIsInviteModalOpen(true);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = inviteEmail.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setInviteError('Please enter a valid email address.');
      return;
    }

    try {
      setIsInviting(true);
      setInviteError(null);
      const res = await api.inviteUser({
        email: trimmedEmail,
        name: inviteName.trim() || undefined,
        role: inviteRole,
      });
      setInviteResult(res);
      setInviteEmail('');
      setInviteName('');
      toast({ variant: 'success', title: `Invited ${res.user.email}` });
      await fetchUsers();
    } catch (err: any) {
      setInviteError(err?.message || 'Failed to invite user.');
    } finally {
      setIsInviting(false);
    }
  };

  return (
    <div className="p-5 sm:p-7 max-w-6xl mx-auto space-y-7">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/60">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-foreground font-sans">
              Team &amp; User Management
            </h1>
            <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary border border-primary/20 font-mono">
              RBAC Enabled
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Manage user accounts, roles, access permissions, and team workspace members.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchUsers}
            isLoading={isLoading}
            leftIcon={<RefreshCw className="h-3 w-3" />}
          >
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={openInviteModal}
            leftIcon={<UserPlus className="h-3.5 w-3.5" />}
          >
            Invite Member
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 p-3 text-xs rounded-xl border border-destructive/30 bg-destructive/10 text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Users Table */}
      <Card className="border-border/80 bg-card/60 backdrop-blur-md specular-card overflow-hidden">
        <div className="p-4 border-b border-border/60 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Workspace Members ({users.length})
            </h2>
          </div>
        </div>

        {isLoading ? (
          <div className="p-4 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between gap-4 px-2 py-2">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-8 w-8 rounded-full" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-3 w-44" />
                  </div>
                </div>
                <Skeleton className="h-6 w-20 rounded-md" />
              </div>
            ))}
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-border/60">
              {users.map((u) => {
                const isCurrent = u.id === currentUser?.id;
                const initials =
                  u.name
                    ?.split(' ')
                    .map((n) => n[0])
                    .join('')
                    .toUpperCase()
                    .slice(0, 2) || u.email.slice(0, 2).toUpperCase();

                return (
                  <div key={u.id} className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {u.avatarUrl ? (
                          <img
                            src={u.avatarUrl}
                            alt={u.name || u.email}
                            className="h-8 w-8 rounded-full border border-border object-cover shrink-0"
                          />
                        ) : (
                          <div className="h-8 w-8 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                            {initials}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-foreground flex items-center gap-1.5">
                            <span className="truncate">{u.name || u.email.split('@')[0]}</span>
                            {isCurrent && (
                              <span className="rounded bg-primary/10 text-primary text-[9px] px-1.5 py-0.5 font-mono font-bold shrink-0">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground break-all">
                            {u.email}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold border',
                            u.role === 'ADMIN'
                              ? 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20'
                              : u.role === 'MEMBER'
                                ? 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20'
                                : 'bg-secondary text-muted-foreground border-border',
                          )}
                        >
                          <Shield className="h-2.5 w-2.5" />
                          {u.role}
                        </span>
                        <span className="font-mono">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </span>
                      </div>

                      <Select
                        aria-label={`Change role for ${u.email}`}
                        className="h-7 bg-background"
                        value={u.role}
                        disabled={updatingUserId === u.id}
                        onChange={(e) => handleRoleChange(u.id, e.target.value)}
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="MEMBER">MEMBER</option>
                        <option value="VIEWER">VIEWER</option>
                      </Select>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/30 border-b border-border/60 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">GitHub Account</th>
                    <th className="py-3 px-4">Joined Date</th>
                    <th className="py-3 px-4 text-right">Change Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {users.map((u) => {
                    const isCurrent = u.id === currentUser?.id;
                    const initials =
                      u.name
                        ?.split(' ')
                        .map((n) => n[0])
                        .join('')
                        .toUpperCase()
                        .slice(0, 2) || u.email.slice(0, 2).toUpperCase();

                    return (
                      <tr key={u.id} className="hover:bg-accent/30 transition-colors">
                        <td className="py-3 px-4 font-medium text-foreground">
                          <div className="flex items-center gap-3">
                            {u.avatarUrl ? (
                              <img
                                src={u.avatarUrl}
                                alt={u.name || u.email}
                                className="h-8 w-8 rounded-full border border-border object-cover shrink-0"
                              />
                            ) : (
                              <div className="h-8 w-8 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                                {initials}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground flex items-center gap-1.5">
                                <span className="truncate">{u.name || u.email.split('@')[0]}</span>
                                {isCurrent && (
                                  <span className="rounded bg-primary/10 text-primary text-[9px] px-1.5 py-0.5 font-mono font-bold shrink-0">
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-muted-foreground font-normal truncate">
                                {u.email}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold border',
                              u.role === 'ADMIN'
                                ? 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20'
                                : u.role === 'MEMBER'
                                  ? 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20'
                                  : 'bg-secondary text-muted-foreground border-border',
                            )}
                          >
                            <Shield className="h-2.5 w-2.5" />
                            {u.role}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-muted-foreground">
                          {u.githubId ? (
                            <span className="flex items-center gap-1.5 font-mono text-[11px] text-foreground">
                              <Github className="h-3.5 w-3.5 text-muted-foreground" />
                              {u.githubId.replace(/^local-gh-/, '@')}
                            </span>
                          ) : (
                            <span className="text-muted-foreground italic text-[11px]">
                              Email user
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4 text-muted-foreground font-mono text-[11px]">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>

                        <td className="py-3 px-4 text-right">
                          <Select
                            aria-label={`Change role for ${u.email}`}
                            className="h-7 bg-background"
                            value={u.role}
                            disabled={updatingUserId === u.id}
                            onChange={(e) => handleRoleChange(u.id, e.target.value)}
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="MEMBER">MEMBER</option>
                            <option value="VIEWER">VIEWER</option>
                          </Select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {/* Invite Member Modal */}
      <Modal
        isOpen={isInviteModalOpen}
        onClose={() => {
          if (isInviting) return;
          setIsInviteModalOpen(false);
          setInviteResult(null);
          setInviteError(null);
        }}
        title={inviteResult ? 'Team Member Provisioned' : 'Invite Team Member'}
        subtitle={
          inviteResult
            ? 'Account created and personal workspace auto-provisioned.'
            : 'Add a new developer or SRE to your TracePulse observability workspace.'
        }
        maxWidth="md"
      >
        {inviteResult ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-400 flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                User <strong>{inviteResult.user.email}</strong> was provisioned successfully.
              </div>
            </div>

            <div>
              <label
                htmlFor="invite-temp-password"
                className="block text-xs font-medium text-foreground mb-1"
              >
                Temporary Password
              </label>
              <input
                id="invite-temp-password"
                type="text"
                readOnly
                value={inviteResult.temporaryPassword}
                className="w-full h-9 px-3 rounded-lg border border-border bg-muted/50 font-mono text-xs text-foreground focus:outline-none select-all"
              />
            </div>

            <div className="pt-2 flex justify-end">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setIsInviteModalOpen(false);
                  setInviteResult(null);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInviteSubmit} noValidate className="space-y-4">
            {inviteError && (
              <div
                role="alert"
                className="p-3 text-xs rounded-lg border border-destructive/30 bg-destructive/10 text-destructive"
              >
                {inviteError}
              </div>
            )}

            <div>
              <label
                htmlFor="invite-email"
                className="block text-xs font-medium text-foreground mb-1"
              >
                Email Address <span className="text-destructive">*</span>
              </label>
              <input
                id="invite-email"
                type="email"
                value={inviteEmail}
                onChange={(e) => {
                  setInviteEmail(e.target.value);
                  if (inviteError) setInviteError(null);
                }}
                placeholder="colleague@company.com"
                disabled={isInviting}
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label
                htmlFor="invite-name"
                className="block text-xs font-medium text-foreground mb-1"
              >
                Full Name <span className="text-muted-foreground">(optional)</span>
              </label>
              <input
                id="invite-name"
                type="text"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="e.g. Grace Hopper"
                disabled={isInviting}
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label
                htmlFor="invite-role"
                className="block text-xs font-medium text-foreground mb-1"
              >
                Role &amp; Permissions
              </label>
              <Select
                id="invite-role"
                wrapperClassName="w-full"
                className="h-9 bg-background"
                value={inviteRole}
                disabled={isInviting}
                onChange={(e) => setInviteRole(e.target.value as 'ADMIN' | 'MEMBER' | 'VIEWER')}
              >
                <option value="ADMIN">ADMIN — Full workspace access</option>
                <option value="MEMBER">MEMBER — View &amp; configure alerts</option>
                <option value="VIEWER">VIEWER — Read-only telemetry</option>
              </Select>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-border/60">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isInviting}
                onClick={() => setIsInviteModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" isLoading={isInviting}>
                Provision User
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export default function UsersManagementPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs">Loading members...</div>}>
      <UsersManagementContent />
    </Suspense>
  );
}
