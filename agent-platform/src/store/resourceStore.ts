import { create } from 'zustand';
import type { Resource, ResourceType, Tool, Skill, Workflow, AgentResource } from '../types';

interface ResourceState {
  resources: Resource[];
  loading: boolean;
  error: string | null;

  // Actions
  loadResources: () => Promise<void>;
  addResource: (resource: Resource) => void;
  updateResource: (id: string, updates: Partial<Resource>) => void;
  deleteResource: (id: string) => void;
  getResourcesByType: (type: ResourceType) => Resource[];
  getResourceById: (id: string) => Resource | undefined;
  getTools: () => Tool[];
  getSkills: () => Skill[];
  getWorkflows: () => Workflow[];
  getAgents: () => AgentResource[];
}

/** File paths relative to public/ for each resource type */
const RESOURCE_PATHS: Record<ResourceType, string> = {
  tool: '/packages/tools',
  skill: '/packages/skills',
  workflow: '/packages/workflows',
  agent: '/packages/agents',
};

/** Known resource files per type — Vite can't glob public/ at runtime, so we list them */
const RESOURCE_FILES: Record<ResourceType, string[]> = {
  tool: [
    'query-order.json', 'query-user.json', 'send-email.json', 'jira-fetch.json', 'jira-comment.json',
    'path-resolver.json', 'fs-read-file.json', 'fs-write-file.json', 'fs-copy-template.json', 'fs-list-dir.json',
    'word-parse.json', 'html-diff-compare.json', 'git-sync-branch.json', 'git-diff-status.json', 'git-commit.json', 'git-push-branch.json',
    'git-multi-repo-status.json',
    'git-sync-branch-venus.json', 'excel-prepare.json', 'liquibase-upload.json', 'liquibase-generate.json', 'git-commit-push-venus.json',
    'branch-checkout.json', 'db-query-template-config.json', 'liquibase-email-template-update.json', 'git-commit-push-mc.json',
  ],
  skill: [
    'customer-support.json',
    'repo-sync.json', 'requirement-intake.json', 'email-template-dev.json',
    'attachment-template-dev.json', 'template-review.json', 'branch-submit.json',
    'jira-intake.json', 'requirement-analysis.json', 'codebase-design.json', 'code-review-findings.json', 'output-writer.json',
    'i18n-intake.json', 'i18n-excel-prep.json', 'i18n-liquibase-generate.json', 'i18n-branch-submit.json',
    'template-intake.json', 'template-db-query.json', 'template-liquibase-update.json', 'template-confirm.json', 'template-branch-submit.json',
    'db-liquibase-generate.json',
  ],
  workflow: ['order-inquiry.json', 'email-workflow.json', 'attachment-workflow.json', 'story-design.json', 'story-review.json', 'i18n-workflow.json', 'update-template-workflow.json', 'liquibase-generate-workflow.json'],
  agent: ['default-agent.json', 'support-agent.json', 'email-agent.json', 'story-agent.json', 'normal-agent.json'],
};

async function fetchResource<T extends Resource>(type: ResourceType, filename: string): Promise<T> {
  const res = await fetch(`${RESOURCE_PATHS[type]}/${filename}`);
  if (!res.ok) throw new Error(`Failed to load ${filename}: ${res.status}`);
  return res.json();
}

export const useResourceStore = create<ResourceState>((set, get) => ({
  resources: [],
  loading: false,
  error: null,

  loadResources: async () => {
    set({ loading: true, error: null });
    try {
      const allResources: Resource[] = [];
      for (const type of ['tool', 'skill', 'workflow', 'agent'] as ResourceType[]) {
        const files = RESOURCE_FILES[type];
        const results = await Promise.allSettled(
          files.map((f) => fetchResource(type as ResourceType, f))
        );
        for (const r of results) {
          if (r.status === 'fulfilled') allResources.push(r.value);
        }
      }
      set({ resources: allResources, loading: false });
    } catch (e) {
      set({ error: (e as Error).message, loading: false });
    }
  },

  addResource: (resource) => {
    set((state) => ({
      resources: [...state.resources, resource],
    }));
  },

  updateResource: (id, updates) => {
    set((state) => ({
      resources: state.resources.map((r) =>
        r.id === id ? ({ ...r, ...updates } as Resource) : r
      ),
    }));
  },

  deleteResource: (id) => {
    set((state) => ({
      resources: state.resources.filter((r) => r.id !== id),
    }));
  },

  getResourcesByType: (type) => {
    return get().resources.filter((r) => r.type === type);
  },

  getResourceById: (id) => {
    return get().resources.find((r) => r.id === id);
  },

  getTools: () => get().resources.filter((r): r is Tool => r.type === 'tool'),
  getSkills: () => get().resources.filter((r): r is Skill => r.type === 'skill'),
  getWorkflows: () => get().resources.filter((r): r is Workflow => r.type === 'workflow'),
  getAgents: () => get().resources.filter((r): r is AgentResource => r.type === 'agent'),
}));
