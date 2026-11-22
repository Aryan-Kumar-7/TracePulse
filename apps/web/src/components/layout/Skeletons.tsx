import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Card } from '@/components/ui/card';

export function DashboardSkeleton() {
  return (
    <div className="space-y-8 animate-in fade-in-50 duration-200">
      {/* Hero Banner Skeleton */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-border/80">
        <div className="space-y-2">
          <Skeleton className="h-7 w-72" />
          <Skeleton className="h-4 w-96" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="h-8 w-36 rounded-lg" />
        </div>
      </div>

      {/* KPI Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i} className="p-5 space-y-3">
            <div className="flex justify-between items-center">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-7 w-7 rounded-lg" />
            </div>
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-3 w-40" />
          </Card>
        ))}
      </div>

      {/* Service Health Cards Skeleton */}
      <div className="space-y-4">
        <div className="space-y-1">
          <Skeleton className="h-5 w-64" />
          <Skeleton className="h-3.5 w-80" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Card key={i} className="p-5 space-y-4">
              <div className="flex justify-between items-start">
                <div className="space-y-1.5">
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-3 w-36" />
                </div>
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/60">
                <Skeleton className="h-10 rounded-lg" />
                <Skeleton className="h-10 rounded-lg" />
                <Skeleton className="h-10 rounded-lg" />
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* Latency Charts Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-3 w-72" />
          <div className="space-y-3 pt-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex justify-between">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-4 w-full rounded-md" />
              </div>
            ))}
          </div>
        </Card>
        <Card className="p-6 space-y-4">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-3 w-72" />
          <div className="space-y-3 pt-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex justify-between">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-4 w-full rounded-md" />
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

export function TraceExplorerSkeleton() {
  return (
    <div className="space-y-6 animate-in fade-in-50 duration-200">
      {/* Search Bar Skeleton */}
      <Card className="p-5 space-y-4">
        <div className="flex justify-between items-center">
          <Skeleton className="h-3 w-48" />
          <Skeleton className="h-3 w-32" />
        </div>
        <div className="flex gap-3">
          <Skeleton className="h-10 flex-1 rounded-xl" />
          <Skeleton className="h-10 w-36 rounded-xl" />
        </div>
        <div className="flex gap-2 pt-2 border-t border-border/60">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-7 w-32 rounded-lg" />
          ))}
        </div>
      </Card>

      {/* Waterfall Skeleton */}
      <Card className="overflow-hidden space-y-0">
        <div className="h-10 border-b border-border bg-muted/30 px-4 flex items-center justify-between">
          <Skeleton className="h-3 w-44" />
          <Skeleton className="h-3 w-64" />
        </div>
        <div className="divide-y divide-border/60">
          {[
            { depth: 0, width: '92%' },
            { depth: 1, width: '65%' },
            { depth: 2, width: '40%' },
            { depth: 2, width: '25%' },
            { depth: 1, width: '30%' },
            { depth: 2, width: '15%' },
          ].map((item, idx) => (
            <div key={idx} className="h-10 flex items-center px-4 gap-4">
              <div
                className="w-5/12 flex items-center gap-2"
                style={{ paddingLeft: `${item.depth * 20}px` }}
              >
                <Skeleton className="h-3 w-3 rounded-xs" />
                <Skeleton className="h-4 w-20 rounded-md" />
                <Skeleton className="h-3 w-32" />
              </div>
              <div className="w-7/12 flex items-center">
                <Skeleton
                  className="h-4 rounded-md"
                  style={{ width: item.width }}
                />
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function IncidentListSkeleton() {
  return (
    <div className="space-y-6 animate-in fade-in-50 duration-200">
      <div className="flex justify-between items-center">
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-3.5 w-80" />
        </div>
        <Skeleton className="h-8 w-36 rounded-lg" />
      </div>

      <div className="flex justify-between p-3 rounded-xl border border-border bg-card">
        <div className="flex gap-2">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-7 w-18 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-7 w-60 rounded-lg" />
      </div>

      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <Card key={i} className="p-5 space-y-3">
            <div className="flex justify-between">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-24 rounded-md" />
                <Skeleton className="h-5 w-20 rounded-md" />
                <Skeleton className="h-5 w-32" />
              </div>
              <Skeleton className="h-8 w-32 rounded-lg" />
            </div>
            <Skeleton className="h-4 w-3/4" />
            <div className="flex gap-4 pt-1">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-3 w-36" />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
