'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { TraceExplorer } from '@/components/trace/TraceExplorer';
import { TraceExplorerSkeleton } from '@/components/layout/Skeletons';
import { useAuth } from '@/lib/auth-context';

function TracesContent() {
  const searchParams = useSearchParams();
  const { activeProject } = useAuth();
  const traceId = searchParams?.get('id') || searchParams?.get('traceId') || null;

  return (
    <div className="flex flex-col bg-background text-foreground">
      <div className="flex-1 p-5 sm:p-7 max-w-7xl mx-auto w-full">
        <TraceExplorer initialTraceId={traceId} projectId={activeProject?.id} />
      </div>
    </div>
  );
}

export default function TracesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-5 sm:p-7 max-w-7xl mx-auto w-full">
          <TraceExplorerSkeleton />
        </div>
      }
    >
      <TracesContent />
    </Suspense>
  );
}
