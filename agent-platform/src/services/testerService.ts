import { callLLM } from './llmService';
import { executeTool } from './toolService';
import type { Tool, Skill, Workflow } from '../types';

function extractJSON(responseText: string): Record<string, unknown> {
  const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/);
  const jsonStr = jsonMatch ? jsonMatch[1] : responseText;
  return JSON.parse(jsonStr);
}

export interface ToolExecutionResult {
  output: Record<string, unknown>;
  durationMs: number;
  schemaMatches: boolean;
  /** When true, the result came from a real backend API call (not LLM simulation). */
  realBackend: boolean;
}

/**
 * Tool IDs that have a real backend executor registered in toolService.
 * These tools call actual APIs (Jira, Git, etc.) instead of LLM simulation.
 */
const REAL_BACKEND_TOOLS = new Set([
  'jira-fetch',
  'jira-comment',
  'query-order',
  'query-user',
  'send-email',
  'path-resolver',
  'fs-read-file',
  'fs-write-file',
  'fs-copy-template',
  'fs-list-dir',
  'word-parse',
  'html-diff-compare',
  'git-sync-branch',
  'git-diff-status',
  'git-commit',
  'git-push-branch',
]);

/**
 * Build an args string from the tool's input for the real backend executor.
 *
 * The backend executors in toolService.ts expect a plain string argument
 * (matching the `/toolId args...` CLI convention). For most tools the first
 * input-schema key's value is the primary argument.
 */
function buildArgsString(tool: Tool, input: Record<string, unknown>): string {
  const keys = Object.keys(tool.inputSchema || {});
  if (keys.length === 0) return '';

  // Always use the first param's value as the primary argument.
  // This matches the CLI convention where `/jira-fetch MDLHK-3090` passes
  // just the ticket key, not a JSON blob.
  return String(input[keys[0]] ?? '');
}

/**
 * Flatten a real backend's raw response into the shape expected by the tool's
 * outputSchema. Jira API v3 returns nested `{ fields: { summary, status: { name }, ... } }`
 * but the outputSchema expects flat keys like `summary`, `status`, `assignee`.
 */
function flattenToolOutput(toolId: string, rawData: unknown): Record<string, unknown> {
  if (toolId === 'jira-fetch' || toolId === 'jira-comment') {
    const data = rawData as Record<string, any>;
    const fields = data.fields || {};
    return {
      issue: data,
      summary: fields.summary || '',
      description: fields.description
        ? (typeof fields.description === 'string' ? fields.description : JSON.stringify(fields.description))
        : '',
      status: fields.status?.name || '',
      assignee: fields.assignee?.displayName || '',
      reporter: fields.reporter?.displayName || '',
      labels: fields.labels || [],
      components: (fields.components || []).map((c: any) => c.name),
      issueType: fields.issuetype?.name || '',
      priority: fields.priority?.name || '',
      comments: (fields.comment?.comments || []).map((c: any) => ({
        author: c.author?.displayName || '',
        body: typeof c.body === 'string' ? c.body : JSON.stringify(c.body),
        created: c.created || '',
      })),
      attachments: (fields.attachment || []).map((a: any) => ({
        filename: a.filename || '',
        size: a.size || 0,
        mimeType: a.mimeType || '',
        downloadURL: a.content || '',
      })),
      created: fields.created || '',
      updated: fields.updated || '',
    };
  }
  return rawData as Record<string, unknown>;
}

/**
 * Execute a Tool call. For tools with a real backend (jira-fetch, git-*, etc.),
 * calls the actual API. For others, falls back to LLM simulation.
 */
export async function simulateToolCall(tool: Tool, input: Record<string, unknown>): Promise<ToolExecutionResult> {
  const start = performance.now();

  // ── Real backend path ──
  if (REAL_BACKEND_TOOLS.has(tool.id)) {
    try {
      const args = buildArgsString(tool, input);
      const result = await executeTool(tool.id, args);
      const durationMs = Math.round(performance.now() - start);

      if (result.success && result.data) {
        // Flatten Jira API response to match the tool's outputSchema
        const output = flattenToolOutput(tool.id, result.data);
        const expectedKeys = Object.keys(tool.outputSchema || {});
        const schemaMatches = expectedKeys.every((k) => k in output);
        return { output, durationMs, schemaMatches, realBackend: true };
      }

      // Real backend failed — return the error as output so the user can see it
      return {
        output: { error: result.error || 'Unknown error', summary: result.summary },
        durationMs,
        schemaMatches: false,
        realBackend: true,
      };
    } catch (e) {
      const durationMs = Math.round(performance.now() - start);
      return {
        output: { error: (e as Error).message },
        durationMs,
        schemaMatches: false,
        realBackend: true,
      };
    }
  }

  // ── LLM simulation fallback ──
  const systemPrompt = [
    `You are simulating the execution of a tool named "${tool.name}".`,
    `Description: ${tool.description}`,
    `Output schema: ${JSON.stringify(tool.outputSchema)}`,
    '',
    'Given the input, respond with ONLY a JSON object matching the output schema keys.',
    'Invent plausible, realistic values. No markdown, no explanation.',
  ].join('\n');

  const response = await callLLM({
    modelId: 'DeepSeek-V4-Pro',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify(input) },
    ],
  });
  const durationMs = Math.round(performance.now() - start);

  const output = extractJSON(response.content);
  const expectedKeys = Object.keys(tool.outputSchema || {});
  const schemaMatches = expectedKeys.every((k) => k in output);

  return { output, durationMs, schemaMatches, realBackend: false };
}

export interface ChainStepResult {
  toolId: string;
  toolName: string;
  output: Record<string, unknown>;
}

/**
 * Simulate a Skill's tool-calling sequence: each tool in `skill.tools` is
 * invoked in order, threading the previous step's output into the next
 * step's input context, via simulateToolCall.
 */
export async function simulateSkillRun(
  skill: Skill,
  tools: Tool[],
  input: Record<string, unknown>
): Promise<ChainStepResult[]> {
  const results: ChainStepResult[] = [];
  let context = { ...input };

  for (const toolId of skill.tools) {
    const tool = tools.find((t) => t.id === toolId);
    if (!tool) continue;
    const { output } = await simulateToolCall(tool, context);
    results.push({ toolId: tool.id, toolName: tool.name, output });
    context = { ...context, ...output };
  }

  return results;
}

export interface WorkflowStepResult {
  stepId: string;
  skillId: string;
  skillName: string;
  steps: ChainStepResult[];
}

/**
 * Simulate a Workflow's execution: each step's skill is run in order via
 * simulateSkillRun, threading accumulated output forward as context.
 */
export async function simulateWorkflowRun(
  workflow: Workflow,
  skills: Skill[],
  tools: Tool[],
  input: Record<string, unknown>
): Promise<WorkflowStepResult[]> {
  const results: WorkflowStepResult[] = [];
  let context = { ...input };

  for (const step of workflow.steps) {
    const skill = skills.find((s) => s.id === step.skillId);
    if (!skill) continue;
    const stepResults = await simulateSkillRun(skill, tools, context);
    results.push({ stepId: step.id, skillId: skill.id, skillName: skill.name, steps: stepResults });
    for (const r of stepResults) context = { ...context, ...r.output };
  }

  return results;
}
