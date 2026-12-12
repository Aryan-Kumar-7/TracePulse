import dagre from '@dagrejs/dagre';
import { MarkerType, Position, type Edge, type Node } from '@xyflow/react';
import type { ServiceMapEdge, ServiceMapNode } from '@/lib/types';

export const NODE_WIDTH = 264;
export const NODE_HEIGHT = 128;

export type LayoutDirection = 'LR' | 'TB';
export type BlastRadiusRole = 'selected' | 'upstream' | 'downstream' | 'unrelated';

export interface FlowServiceNodeData extends Record<string, unknown> {
  node: ServiceMapNode;
  direction: LayoutDirection;
  isFocusMode: boolean;
  isSelected: boolean;
  isSearchDimmed: boolean;
  blastRole: BlastRadiusRole;
}

export interface FlowTrafficEdgeData extends Record<string, unknown> {
  edge: ServiceMapEdge;
  isFocusMode: boolean;
  isHighlighted: boolean;
  isSelected: boolean;
}

export type ServiceFlowNode = Node<FlowServiceNodeData, 'serviceNode'>;
export type TrafficFlowEdge = Edge<FlowTrafficEdgeData, 'trafficEdge'>;

export interface BlastRadiusResult {
  upstreamIds: Set<string>;
  downstreamIds: Set<string>;
  relatedNodeIds: Set<string>;
  relatedEdgeIds: Set<string>;
}

/**
 * Computes upstream callers and downstream dependencies for a focused node using BFS.
 */
export function computeBlastRadius(
  focusNodeId: string | null,
  edges: ServiceMapEdge[],
): BlastRadiusResult {
  const upstreamIds = new Set<string>();
  const downstreamIds = new Set<string>();
  const relatedNodeIds = new Set<string>();
  const relatedEdgeIds = new Set<string>();

  if (!focusNodeId) {
    return { upstreamIds, downstreamIds, relatedNodeIds, relatedEdgeIds };
  }

  relatedNodeIds.add(focusNodeId);

  const outgoing = new Map<string, ServiceMapEdge[]>();
  const incoming = new Map<string, ServiceMapEdge[]>();

  for (const edge of edges) {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source)!.push(edge);

    if (!incoming.has(edge.target)) incoming.set(edge.target, []);
    incoming.get(edge.target)!.push(edge);
  }

  // Downstream BFS
  const downQueue: string[] = [focusNodeId];
  const visitedDown = new Set<string>([focusNodeId]);
  while (downQueue.length > 0) {
    const curr = downQueue.shift()!;
    for (const edge of outgoing.get(curr) || []) {
      relatedEdgeIds.add(edge.id);
      relatedNodeIds.add(edge.target);
      if (edge.target !== focusNodeId) {
        downstreamIds.add(edge.target);
      }
      if (!visitedDown.has(edge.target)) {
        visitedDown.add(edge.target);
        downQueue.push(edge.target);
      }
    }
  }

  // Upstream BFS
  const upQueue: string[] = [focusNodeId];
  const visitedUp = new Set<string>([focusNodeId]);
  while (upQueue.length > 0) {
    const curr = upQueue.shift()!;
    for (const edge of incoming.get(curr) || []) {
      relatedEdgeIds.add(edge.id);
      relatedNodeIds.add(edge.source);
      if (edge.source !== focusNodeId) {
        upstreamIds.add(edge.source);
      }
      if (!visitedUp.has(edge.source)) {
        visitedUp.add(edge.source);
        upQueue.push(edge.source);
      }
    }
  }

  return { upstreamIds, downstreamIds, relatedNodeIds, relatedEdgeIds };
}

/**
 * Computes Dagre positions for all service topology nodes with generous edge spacing.
 */
export function layoutTopologyGraph(
  apiNodes: ServiceMapNode[],
  apiEdges: ServiceMapEdge[],
  options: {
    direction: LayoutDirection;
    focusNodeId: string | null;
    selectedNodeId: string | null;
    selectedEdgeId: string | null;
    searchQuery?: string;
  },
): { nodes: ServiceFlowNode[]; edges: TrafficFlowEdge[] } {
  const isHorizontal = options.direction === 'LR';
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: options.direction,
    nodesep: isHorizontal ? 84 : 90,
    ranksep: isHorizontal ? 225 : 155,
    marginx: 48,
    marginy: 48,
  });

  for (const node of apiNodes) {
    g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }

  for (const edge of apiEdges) {
    if (g.hasNode(edge.source) && g.hasNode(edge.target)) {
      g.setEdge(edge.source, edge.target);
    }
  }

  dagre.layout(g);

  const blast = computeBlastRadius(options.focusNodeId, apiEdges);
  const isFocusMode = Boolean(options.focusNodeId);
  const q = (options.searchQuery || '').trim().toLowerCase();

  const nodes: ServiceFlowNode[] = apiNodes.map((node) => {
    const pos = g.node(node.id);
    let blastRole: BlastRadiusRole = 'unrelated';
    if (!isFocusMode) {
      blastRole = 'selected';
    } else if (node.id === options.focusNodeId) {
      blastRole = 'selected';
    } else if (blast.upstreamIds.has(node.id)) {
      blastRole = 'upstream';
    } else if (blast.downstreamIds.has(node.id)) {
      blastRole = 'downstream';
    }

    const isSearchDimmed =
      Boolean(q) &&
      !node.label.toLowerCase().includes(q) &&
      !node.type.toLowerCase().includes(q);

    return {
      id: node.id,
      type: 'serviceNode',
      position: {
        x: (pos?.x ?? 0) - NODE_WIDTH / 2,
        y: (pos?.y ?? 0) - NODE_HEIGHT / 2,
      },
      sourcePosition: isHorizontal ? Position.Right : Position.Bottom,
      targetPosition: isHorizontal ? Position.Left : Position.Top,
      data: {
        node,
        direction: options.direction,
        isFocusMode,
        isSelected: options.selectedNodeId === node.id,
        isSearchDimmed,
        blastRole,
      },
    };
  });

  const edges: TrafficFlowEdge[] = apiEdges.map((edge) => {
    const isHighlighted = !isFocusMode || blast.relatedEdgeIds.has(edge.id);
    const strokeColor =
      edge.status === 'BREACH'
        ? '#f43f5e'
        : edge.status === 'DEGRADED'
          ? '#f59e0b'
          : '#3b82f6';

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: 'trafficEdge',
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: strokeColor,
        width: 14,
        height: 14,
      },
      data: {
        edge,
        isFocusMode,
        isHighlighted,
        isSelected: options.selectedEdgeId === edge.id,
      },
    };
  });

  return { nodes, edges };
}
