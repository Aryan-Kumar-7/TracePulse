'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Github, Hash, Layers, Rocket } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { GithubIntegrationCard } from '@/components/integrations/GithubIntegrationCard';
import { SlackIntegrationCard } from '@/components/integrations/SlackIntegrationCard';
import { CloudDeploymentsCard } from '@/components/integrations/CloudDeploymentsCard';

type IntegrationTab = 'all' | 'github' | 'slack' | 'deployments';

function IntegrationsContent() {
  const searchParams = useSearchParams();
  const { activeProject } = useAuth();
  const [activeTab, setActiveTab] = useState<IntegrationTab>('all');

  // Auto-focus relevant tab when returning from an OAuth callback
  useEffect(() => {
    if (searchParams.get('installation_id')) {
      setActiveTab('github');
    } else if (searchParams.get('slack') || searchParams.get('slack_error')) {
      setActiveTab('slack');
    } else if (searchParams.get('vercel') || searchParams.get('vercel_error')) {
      setActiveTab('deployments');
    }
  }, [searchParams]);

  return (
    <div className="bg-background text-foreground flex flex-col font-sans">
      <div className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-border/80">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                Integrations
              </h1>
              {activeProject && (
                <span className="rounded-full bg-secondary border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  Project: <strong className="text-foreground">{activeProject.name}</strong>
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-2xl">
              Connect GitHub, Slack, Vercel, and Render for autonomous incident triage, real-time
              alerts, and deployment regression correlation.
            </p>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as IntegrationTab)}>
          <TabsList className="flex flex-wrap h-auto w-full sm:w-auto justify-start gap-1 p-1">
            <TabsTrigger value="all" className="gap-1.5">
              <Layers className="h-3.5 w-3.5" />
              All Integrations
            </TabsTrigger>
            <TabsTrigger value="github" className="gap-1.5">
              <Github className="h-3.5 w-3.5" />
              GitHub
            </TabsTrigger>
            <TabsTrigger value="slack" className="gap-1.5">
              <Hash className="h-3.5 w-3.5" />
              Slack
            </TabsTrigger>
            <TabsTrigger value="deployments" className="gap-1.5">
              <Rocket className="h-3.5 w-3.5" />
              Vercel &amp; Render
            </TabsTrigger>
          </TabsList>

          <TabsContent value="all" className="space-y-6 mt-5">
            <GithubIntegrationCard
              projectId={activeProject?.id}
              projectName={activeProject?.name}
            />
            <SlackIntegrationCard
              projectId={activeProject?.id}
              projectName={activeProject?.name}
            />
            <CloudDeploymentsCard
              projectId={activeProject?.id}
              projectName={activeProject?.name}
            />
          </TabsContent>

          <TabsContent value="github" className="mt-5">
            <GithubIntegrationCard
              projectId={activeProject?.id}
              projectName={activeProject?.name}
            />
          </TabsContent>

          <TabsContent value="slack" className="mt-5">
            <SlackIntegrationCard
              projectId={activeProject?.id}
              projectName={activeProject?.name}
            />
          </TabsContent>

          <TabsContent value="deployments" className="mt-5">
            <CloudDeploymentsCard
              projectId={activeProject?.id}
              projectName={activeProject?.name}
            />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

export default function IntegrationsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-5xl mx-auto p-6 space-y-6">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <IntegrationsContent />
    </Suspense>
  );
}
