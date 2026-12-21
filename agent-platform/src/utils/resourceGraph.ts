import type { Resource, ResourceType } from '../types';

export interface GraphNode {
  id: string;
  type: ResourceType;
  label: string;
  description: string;
  /** True when this id is referenced by a parent but no matching resource JSON exists yet. */
  missing: boolean;
}

export interface ResourceGraph {
  nodes: GraphNode[];
  edges: Array<[string, string]>;
}

const LAYER_ORDER: ResourceType[] = ['agent', 'workflow', 'skill', 'tool'];

/** The ids of a resource's direct children in the tool/skill/workflow/agent hierarchy. */
function childIdsOf(resource: Resource): string[] {
  switch (resource.type) {
    case 'agent': {
      // An agent may call workflows, skills and tools directly (not just via a workflow).
      const ids = [
        ...(resource.availableWorkflows || []),
        ...(resource.availableSkills || []),
        ...(resource.availableTools || []),
      ];
      return [...new Set(ids)];
    }
    case 'workflow':
      return [...new Set(resource.steps.map((s) => s.skillId))];
    case 'skill':
      return [...new Set(resource.tools)];
    case 'tool':
      return [];
  }
}

/**
 * Deterministically build the "what does this node call" graph for a resource,
 * by walking its declared references (availableWorkflows/availableSkills/
 * availableTools, workflow.steps[].skillId, skill.tools[]) down to leaf tools.
 * No LLM involved — this only reflects what's actually declared in the JSON
 * definitions, so it's always in sync and safe to recompute on every render.
 *
 * Ids referenced by a parent but without a matching resource (e.g. a planned
 * tool that hasn't been implemented yet) still appear as `missing: true` nodes,
 * so the graph reflects the full intended call tree, not just what exists.
 */
export function buildResourceGraph(resources: Resource[], rootId: string): ResourceGraph {
  const byId = new Map(resources.map((r) => [r.id, r]));
  const root = byId.get(rootId);
  if (!root) return { nodes: [], edges: [] };

  const nodes = new Map<string, GraphNode>();
  const edges: Array<[string, string]> = [];
  const edgeKeys = new Set<string>();
  const queue: string[] = [rootId];
  nodes.set(rootId, {
    id: root.id,
    type: root.type,
    label: root.name,
    description: root.description,
    missing: false,
  });

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const current = byId.get(currentId);
    if (!current) continue;

    for (const childId of childIdsOf(current)) {
      const edgeKey = `${currentId}->${childId}`;
      if (!edgeKeys.has(edgeKey)) {
        edgeKeys.add(edgeKey);
        edges.push([currentId, childId]);
      }
      if (nodes.has(childId)) continue;

      const child = byId.get(childId);
      // Infer the missing child's layer from its parent (one level down),
      // falling back to 'tool' (the deepest layer) when the parent is already a tool.
      const parentLayerIdx = LAYER_ORDER.indexOf(current.type);
      const inferredType = LAYER_ORDER[Math.min(parentLayerIdx + 1, LAYER_ORDER.length - 1)];

      nodes.set(childId, {
        id: childId,
        type: child?.type || inferredType,
        label: child?.name || childId,
        description: child?.description || '(未找到对应的资源定义 — 可能是规划中但尚未实现的 tool/skill)',
        missing: !child,
      });
      queue.push(childId);
    }
  }

  return { nodes: [...nodes.values()], edges };
}

export { LAYER_ORDER };
