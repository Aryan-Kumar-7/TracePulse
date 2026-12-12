'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type EdgeMouseHandler,
  type NodeMouseHandler,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { AlertTriangle, Crosshair } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import type { ServiceMapEdge, ServiceMapNode } from '@/lib/types';
import { ServiceNodeCard } from './ServiceNodeCard';
import { TrafficEdge } from './TrafficEdge';
import {
  layoutTopologyGraph,
  type LayoutDirection,
  type ServiceFlowNode,
  type TrafficFlowEdge,
} from './topology-layout';

const nodeTypes = {
  serviceNode: ServiceNodeCard,
};

const edgeTypes = {
  trafficEdge: TrafficEdge,
};

export interface ServiceMapCanvasProps {
  nodes: ServiceMapNode[];
  edges: ServiceMapEdge[];
  direction: LayoutDirection;
  searchQuery: string;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  layoutNonce: number;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
}

function InnerServiceMapCanvas({
  nodes: apiNodes,
  edges: apiEdges,
  direction,
  searchQuery,
  selectedNodeId,
  selectedEdgeId,
  layoutNonce,
  onSelectNode,
  onSelectEdge,
}: ServiceMapCanvasProps) {
  const { theme } = useTheme();
  const { fitView } = useReactFlow();
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const focusNodeId = hoveredNodeId || selectedNodeId;

  const laidOut = useMemo(
    () =>
      layoutTopologyGraph(apiNodes, apiEdges, {
        direction,
        focusNodeId,
        selectedNodeId,
        selectedEdgeId,
        searchQuery,
      }),
    [
      apiNodes,
      apiEdges,
      direction,
      focusNodeId,
      selectedNodeId,
      selectedEdgeId,
      searchQuery,
    ],
  );

  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState<ServiceFlowNode>(
    laidOut.nodes,
  );
  const [flowEdges, setFlowEdges, onEdgesChange] = useEdgesState<TrafficFlowEdge>(
    laidOut.edges,
  );
  const hasFittedOnceRef = useRef(false);

  // Sync focus/search/metric updates without overriding user-dragged positions
  useEffect(() => {
    setFlowNodes((prev) => {
      const prevPos = new Map(prev.map((n) => [n.id, n.position]));
      const sameStructure =
        prev.length === laidOut.nodes.length &&
        laidOut.nodes.every((n) => prevPos.has(n.id));

      if (!sameStructure) {
        return laidOut.nodes;
      }

      return laidOut.nodes.map((n) => ({
        ...n,
        position: prevPos.get(n.id) || n.position,
      }));
    });
    setFlowEdges(laidOut.edges);
  }, [laidOut, setFlowNodes, setFlowEdges]);

  // Snap to fresh Dagre layout & fit viewport on initial load, explicit Fit click, or direction switch
  useEffect(() => {
    if (apiNodes.length === 0) return;
    setFlowNodes(laidOut.nodes);
    const t = setTimeout(() => {
      fitView({ padding: 0.18, duration: hasFittedOnceRef.current ? 280 : 0 });
      hasFittedOnceRef.current = true;
    }, 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutNonce, direction, fitView]);

  useEffect(() => {
    if (apiNodes.length > 0 && !hasFittedOnceRef.current) {
      const t = setTimeout(() => {
        fitView({ padding: 0.18, duration: 0 });
        hasFittedOnceRef.current = true;
      }, 50);
      return () => clearTimeout(t);
    }
  }, [apiNodes.length, fitView]);

  const handleNodeClick: NodeMouseHandler<ServiceFlowNode> = useCallback(
    (_event, node) => {
      onSelectEdge(null);
      onSelectNode(node.id);
    },
    [onSelectEdge, onSelectNode],
  );

  const handleEdgeClick: EdgeMouseHandler<TrafficFlowEdge> = useCallback(
    (_event, edge) => {
      onSelectNode(null);
      onSelectEdge(edge.id);
    },
    [onSelectEdge, onSelectNode],
  );

  const handleNodeMouseEnter: NodeMouseHandler<ServiceFlowNode> = useCallback(
    (_event, node) => {
      setHoveredNodeId(node.id);
    },
    [],
  );

  const handleNodeMouseLeave: NodeMouseHandler<ServiceFlowNode> = useCallback(() => {
    setHoveredNodeId(null);
  }, []);

  const handlePaneClick = useCallback(() => {
    setHoveredNodeId(null);
    onSelectNode(null);
    onSelectEdge(null);
  }, [onSelectNode, onSelectEdge]);

  const isDark = theme === 'dark';
  const breachedNodes = useMemo(
    () => apiNodes.filter((n) => n.healthStatus === 'BREACH'),
    [apiNodes],
  );

  return (
    <div className="absolute inset-0 overflow-hidden bg-background">
      {/* Subtle architectural spotlight gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: isDark
            ? 'radial-gradient(circle at 50% 40%, rgba(59, 130, 246, 0.08), transparent 65%)'
            : 'radial-gradient(circle at 50% 40%, rgba(37, 99, 235, 0.05), transparent 65%)',
        }}
      />

      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={handleNodeClick}
        onEdgeClick={handleEdgeClick}
        onNodeMouseEnter={handleNodeMouseEnter}
        onNodeMouseLeave={handleNodeMouseLeave}
        onPaneClick={handlePaneClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.25}
        maxZoom={1.85}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1.2}
          color={isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(100, 116, 139, 0.2)'}
        />
        <Controls position="bottom-left" showInteractive={false} />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(n) => {
            const status = (n.data as any)?.node?.healthStatus;
            if (status === 'BREACH') return '#f43f5e';
            if (status === 'DEGRADED') return '#f59e0b';
            return '#10b981';
          }}
          maskColor={isDark ? 'rgba(9, 13, 22, 0.7)' : 'rgba(241, 245, 249, 0.72)'}
        />
      </ReactFlow>

      {/* Top-Right Quick Breach Focus Pill */}
      {breachedNodes.length > 0 && (
        <div className="absolute top-3 right-3 z-10 flex flex-wrap items-center gap-1.5">
          {breachedNodes.slice(0, 3).map((bn) => (
            <button
              key={bn.id}
              onClick={() => {
                onSelectEdge(null);
                onSelectNode(bn.id);
              }}
              className="flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/12 px-2.5 py-1 text-[11px] font-mono font-semibold text-rose-600 dark:text-rose-300 backdrop-blur-md shadow-sm hover:bg-rose-500/20 transition-colors"
              title={`Inspect breached node ${bn.label}`}
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>{bn.label}</span>
              <Crosshair className="h-3 w-3 opacity-75" />
            </button>
          ))}
        </div>
      )}

      {/* Bottom-Center Sleek Legend Pill */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 hidden sm:flex items-center gap-3 rounded-full border border-border/80 bg-card/90 px-3.5 py-1.5 text-[10px] font-mono text-muted-foreground backdrop-blur-md shadow-sm">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Healthy
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          Degraded / Upstream Impact
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-rose-500" />
          Breach
        </span>
        <span className="text-border">|</span>
        <span>Hover or click node for Blast Radius</span>
      </div>
    </div>
  );
}

export function ServiceMapCanvas(props: ServiceMapCanvasProps) {
  return (
    <ReactFlowProvider>
      <InnerServiceMapCanvas {...props} />
    </ReactFlowProvider>
  );
}
