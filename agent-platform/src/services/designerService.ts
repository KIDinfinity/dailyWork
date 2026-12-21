import { callLLM } from './llmService';
import type { Resource, ResourceType, Tool, Skill, Workflow, AgentResource } from '../types';

/** Extract a JSON object from an LLM response, tolerating ```json fences. */
function extractJSON(responseText: string): Record<string, unknown> {
  const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/);
  const jsonStr = jsonMatch ? jsonMatch[1] : responseText;
  return JSON.parse(jsonStr);
}

function capabilitySummary(resources: Resource[]): string {
  const tools = resources.filter((r): r is Tool => r.type === 'tool');
  const skills = resources.filter((r): r is Skill => r.type === 'skill');
  const workflows = resources.filter((r): r is Workflow => r.type === 'workflow');

  return [
    '## Existing Tools',
    tools.map((t) => `- ${t.id}: ${t.name} — ${t.description}`).join('\n') || '(none)',
    '',
    '## Existing Skills',
    skills.map((s) => `- ${s.id}: ${s.name} — ${s.description} (tools: ${s.tools.join(', ')})`).join('\n') || '(none)',
    '',
    '## Existing Workflows',
    workflows.map((w) => `- ${w.id}: ${w.name} — ${w.description}`).join('\n') || '(none)',
  ].join('\n');
}

const SYSTEM_PROMPTS: Record<ResourceType, (resources: Resource[]) => string> = {
  tool: () =>
    [
      'You are an Agent Platform asset designer. Generate a Tool definition from the user request.',
      '',
      '## Response Format',
      'Respond with ONLY a JSON object, no markdown, no explanation:',
      '{',
      '  "id": "<kebab-case-id>",',
      '  "name": "<human readable name>",',
      '  "description": "<what this tool does>",',
      '  "inputSchema": { "<field>": "<type>" },',
      '  "outputSchema": { "<field>": "<type>" }',
      '}',
    ].join('\n'),

  skill: (resources) =>
    [
      'You are an Agent Platform asset designer. Generate a Skill definition from the user request.',
      'A Skill groups one or more Tools into a reusable business capability.',
      '',
      capabilitySummary(resources),
      '',
      '## Response Format',
      'Respond with ONLY a JSON object, no markdown, no explanation:',
      '{',
      '  "id": "<kebab-case-id>",',
      '  "name": "<human readable name>",',
      '  "description": "<what this skill does>",',
      '  "tools": ["<tool id>", "..."]',
      '}',
      '',
      'Rules:',
      '- Prefer referencing existing tool ids when relevant',
      '- Order tools logically',
    ].join('\n'),

  workflow: (resources) =>
    [
      'You are an Agent Platform asset designer. Generate a Workflow definition from the user request.',
      'A Workflow is a deterministic ordered sequence of steps, each backed by a Skill.',
      '',
      capabilitySummary(resources),
      '',
      '## Response Format',
      'Respond with ONLY a JSON object, no markdown, no explanation:',
      '{',
      '  "id": "<kebab-case-id>",',
      '  "name": "<human readable name>",',
      '  "description": "<what this workflow does>",',
      '  "steps": [',
      '    { "id": "step-1", "skillId": "<skill id>", "description": "<what this step does>" }',
      '  ]',
      '}',
      '',
      'Rules:',
      '- Each step must reference a valid skillId from the existing skills',
      '- Steps should be ordered logically',
      '- Use at least one step',
    ].join('\n'),

  agent: (resources) =>
    [
      'You are an Agent Platform asset designer. Generate an Agent definition from the user request.',
      'An Agent is a planning-only entity that selects from available tools, skills and workflows.',
      '',
      capabilitySummary(resources),
      '',
      '## Response Format',
      'Respond with ONLY a JSON object, no markdown, no explanation:',
      '{',
      '  "id": "<kebab-case-id>",',
      '  "name": "<human readable name>",',
      '  "description": "<what this agent is responsible for>",',
      '  "availableTools": ["<tool id>"],',
      '  "availableSkills": ["<skill id>"],',
      '  "availableWorkflows": ["<workflow id>"]',
      '}',
    ].join('\n'),
};

export async function generateAsset(
  resourceType: ResourceType,
  userPrompt: string,
  resources: Resource[]
): Promise<Resource> {
  const systemPrompt = SYSTEM_PROMPTS[resourceType](resources);

  const response = await callLLM({
    modelId: 'DeepSeek-V4-Pro',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  });

  const parsed = extractJSON(response.content);
  return normalizeAsset(resourceType, parsed);
}

/** Fill in sane defaults so a partial/malformed LLM response still renders. */
function normalizeAsset(resourceType: ResourceType, parsed: Record<string, unknown>): Resource {
  const id = (parsed.id as string) || `${resourceType}-${Date.now()}`;
  const name = (parsed.name as string) || 'Untitled';
  const description = (parsed.description as string) || '';

  switch (resourceType) {
    case 'tool':
      return {
        id,
        type: 'tool',
        name,
        description,
        inputSchema: (parsed.inputSchema as Record<string, string>) || {},
        outputSchema: (parsed.outputSchema as Record<string, string>) || {},
      } as Tool;
    case 'skill':
      return {
        id,
        type: 'skill',
        name,
        description,
        tools: (parsed.tools as string[]) || [],
      } as Skill;
    case 'workflow':
      return {
        id,
        type: 'workflow',
        name,
        description,
        steps: ((parsed.steps as Record<string, unknown>[]) || []).map((s, i) => ({
          id: (s.id as string) || `step-${i + 1}`,
          skillId: (s.skillId as string) || '',
          description: (s.description as string) || '',
        })),
      } as Workflow;
    case 'agent':
      return {
        id,
        type: 'agent',
        name,
        description,
        availableTools: (parsed.availableTools as string[]) || [],
        availableSkills: (parsed.availableSkills as string[]) || [],
        availableWorkflows: (parsed.availableWorkflows as string[]) || [],
      } as AgentResource;
  }
}
