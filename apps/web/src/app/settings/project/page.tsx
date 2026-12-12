'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  FolderGit2,
  Github,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';

function ProjectSettingsContent() {
  const router = useRouter();
  const { activeProject, projects, refreshUser } = useAuth();
  const { toast } = useToast();

  const [copiedId, setCopiedId] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleCopyId = () => {
    if (!activeProject?.id) return;
    navigator.clipboard.writeText(activeProject.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleRequestDelete = () => {
    if (!activeProject?.id) return;
    if (projects.length <= 1) {
      setDeleteError('You cannot delete your only project. Create another project first.');
      return;
    }
    setDeleteError(null);
    setConfirmDeleteOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!activeProject?.id) return;
    const deletedName = activeProject.name;

    try {
      setIsDeleting(true);
      setDeleteError(null);
      await api.deleteProject(activeProject.id);
      setConfirmDeleteOpen(false);
      await refreshUser();
      toast({
        variant: 'success',
        title: `Project "${deletedName}" deleted`,
      });
      router.push('/');
    } catch (err: any) {
      setDeleteError(err?.message || 'Failed to delete project.');
      setConfirmDeleteOpen(false);
    } finally {
      setIsDeleting(false);
    }
  };

  if (!activeProject) {
    return (
      <div className="p-8 text-center text-xs text-muted-foreground">
        No active project selected.
      </div>
    );
  }

  return (
    <div className="p-5 sm:p-7 max-w-4xl mx-auto space-y-7">
      {/* Header */}
      <div className="pb-4 border-b border-border/60">
        <h1 className="text-xl font-bold tracking-tight text-foreground font-sans">
          General Project Settings
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Manage configuration, project identification, and metadata for {activeProject.name}.
        </p>
      </div>

      {deleteError && (
        <div
          role="alert"
          className="p-3 text-xs rounded-xl border border-destructive/30 bg-destructive/10 text-destructive flex items-center gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{deleteError}</span>
        </div>
      )}

      {/* Project Information Card */}
      <Card className="p-6 border-border/80 bg-card/60 backdrop-blur-md specular-card space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Project Identity
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-muted-foreground mb-1">Project Name</label>
            <div className="font-semibold text-foreground bg-muted/40 p-2.5 rounded-lg border border-border/60">
              {activeProject.name}
            </div>
          </div>

          <div>
            <label className="block text-muted-foreground mb-1">Project Slug</label>
            <div className="font-mono text-foreground bg-muted/40 p-2.5 rounded-lg border border-border/60">
              {activeProject.slug}
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="project-uuid"
            className="block text-xs text-muted-foreground mb-1"
          >
            Project ID (UUID)
          </label>
          <div className="flex items-center gap-2">
            <input
              id="project-uuid"
              type="text"
              readOnly
              value={activeProject.id}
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
      </Card>

      {/* GitHub Integration Status Card */}
      <Card className="p-6 border-border/80 bg-card/60 backdrop-blur-md specular-card space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Github className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              GitHub Repository Link
            </h2>
          </div>
          <Link
            href="/settings/integrations"
            className="text-xs text-primary hover:underline flex items-center gap-1 font-medium"
          >
            Manage Integration <ExternalLink className="h-3 w-3" />
          </Link>
        </div>

        {activeProject.githubRepoOwner && activeProject.githubRepoName ? (
          <div className="p-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FolderGit2 className="h-4 w-4 shrink-0" />
              <span className="font-mono font-medium truncate">
                {activeProject.githubRepoOwner}/{activeProject.githubRepoName}
              </span>
            </div>
            <span className="text-[10px] uppercase font-semibold bg-emerald-500/20 px-2 py-0.5 rounded shrink-0">
              Connected
            </span>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No GitHub repository connected to this project. Connect a repository to correlate AI
            incident diagnoses directly with suspect commits and automated issues.
          </p>
        )}
      </Card>

      {/* Danger Zone */}
      <Card className="p-6 border-destructive/30 bg-destructive/5 backdrop-blur-md space-y-4">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-destructive">
            Danger Zone
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Permanently delete project <strong>{activeProject.name}</strong>. All traces, incidents,
            alert rules, and ingestion keys under this project will be removed.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <span className="text-xs text-muted-foreground">
            {projects.length <= 1
              ? 'Cannot delete your only remaining project.'
              : 'This action is immediate and non-reversible.'}
          </span>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={handleRequestDelete}
            disabled={projects.length <= 1 || isDeleting}
            isLoading={isDeleting}
            className="disabled:opacity-65"
            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
          >
            Delete Project
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title={`Delete "${activeProject.name}"?`}
        description="This will permanently delete all associated ingestion API keys, incidents, alerts, and deployment connections. This action cannot be undone."
        confirmLabel="Delete Project"
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

export default function ProjectSettingsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs">Loading settings...</div>}>
      <ProjectSettingsContent />
    </Suspense>
  );
}
