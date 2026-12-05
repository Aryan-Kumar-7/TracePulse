'use client';

import React, { Suspense, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  Github,
  Mail,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils';

function UsersManagementContent() {
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Invite modal state
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'MEMBER' | 'VIEWER'>('MEMBER');
  const [isInviting, setIsInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState<any | null>(null);

  const fetchUsers = async () => {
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
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      await api.updateUserRole(userId, newRole);
      await fetchUsers();
    } catch (err: any) {
      setError(err?.message || 'Failed to update user role.');
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;

    try {
      setIsInviting(true);
      setError(null);
      const res = await api.inviteUser({
        email: inviteEmail.trim(),
        name: inviteName.trim() || undefined,
        role: inviteRole,
      });
      setInviteResult(res);
      setInviteEmail('');
      setInviteName('');
      await fetchUsers();
    } catch (err: any) {
      setError(err?.message || 'Failed to invite user.');
    } finally {
      setIsInviting(false);
    }
  };

  return (
    <div className="p-5 sm:p-7 max-w-6xl mx-auto space-y-7">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/60">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-xl font-bold tracking-tight text-foreground font-sans">
              Team & User Management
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
            variant="outline"
            size="sm"
            onClick={fetchUsers}
            isLoading={isLoading}
            leftIcon={<RefreshCw className="h-3 w-3" />}
          >
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setInviteResult(null);
              setIsInviteModalOpen(true);
            }}
            leftIcon={<UserPlus className="h-3.5 w-3.5" />}
          >
            Invite Member
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 text-xs rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-500">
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
          <div className="p-8 text-center text-xs text-muted-foreground">
            <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-primary" />
            Loading team members...
          </div>
        ) : (
          <div className="overflow-x-auto">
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
                      .slice(0, 2) ||
                    u.email.slice(0, 2).toUpperCase();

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
                          <div>
                            <div className="font-semibold text-foreground flex items-center gap-1.5">
                              <span>{u.name || u.email.split('@')[0]}</span>
                              {isCurrent && (
                                <span className="rounded bg-primary/10 text-primary text-[9px] px-1.5 py-0.2 font-mono font-bold">
                                  You
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground font-normal">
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
                              ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20'
                              : u.role === 'MEMBER'
                                ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20'
                                : 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20',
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
                        <select
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value)}
                          className="h-7 px-2 text-xs rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                        >
                          <option value="ADMIN">ADMIN</option>
                          <option value="MEMBER">MEMBER</option>
                          <option value="VIEWER">VIEWER</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Invite Member Modal */}
      <Modal
        isOpen={isInviteModalOpen}
        onClose={() => {
          setIsInviteModalOpen(false);
          setInviteResult(null);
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
            <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-600 dark:text-emerald-400 flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                User <strong>{inviteResult.user.email}</strong> was provisioned successfully.
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Temporary Password
              </label>
              <input
                type="text"
                readOnly
                value={inviteResult.temporaryPassword}
                className="w-full h-9 px-3 rounded-lg border border-border bg-muted/50 font-mono text-xs text-foreground focus:outline-none select-all"
              />
            </div>

            <div className="pt-2 flex justify-end">
              <Button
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
          <form onSubmit={handleInviteSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Email Address <span className="text-rose-500">*</span>
              </label>
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="colleague@company.com"
                required
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Full Name <span className="text-muted-foreground">(optional)</span>
              </label>
              <input
                type="text"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="e.g. Grace Hopper"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Role & Permissions
              </label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as any)}
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="ADMIN">ADMIN — Full access to all projects, keys, and alerts</option>
                <option value="MEMBER">MEMBER — Can view telemetry and create alert rules</option>
                <option value="VIEWER">VIEWER — Read-only access to traces and incidents</option>
              </select>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-border/60">
              <Button
                type="button"
                variant="outline"
                size="sm"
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
