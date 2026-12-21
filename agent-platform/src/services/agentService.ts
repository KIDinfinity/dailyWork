import type { CallTraceNode, Resource, AgentResource, Workflow, Skill, Tool, Plan, PlanStep } from '../types';
import { callLLM } from './llmService';
import { buildSimpleTrace, buildDetailTrace, saveLogs } from './logService';
import { resolveModelForAgent } from './configService';
import { executeTool } from './toolService';

/**
 * Agent orchestrator — planning + execution mode.
 * Agent generates a Plan (list of steps), then executes each step's tools.
 */
export interface AgentRunOptions {
  chatId: string;
  sequence: number;
  userPrompt: string;
  detailLog: boolean;
  downloadLog: boolean;
  agent: AgentResource;
  resources: Resource[];
  workingDirectory?: string;
  onStreamChunk?: (chunk: string) => void;
  /**
   * Global model override (e.g. picked in the chat toolbar). Takes priority over the
   * agent's own `defaultModel`/`allowedModels` when set.
   */
  modelOverride?: string;
  /** AbortSignal to cancel an in-progress agent run */
  abortSignal?: AbortSignal;
}

export interface AgentRunResult {
  content: string;
  plan: Plan;
  simpleTrace: ReturnType<typeof buildSimpleTrace>;
  detailTrace?: ReturnType<typeof buildDetailTrace>;
}

/** Result of executing a single tool */
interface ToolExecResult {
  toolId: string;
  success: boolean;
  data?: unknown;
  error?: string;
}

/** Check if the agent is the default general-purpose agent */
function isDefaultAgent(agent: AgentResource): boolean {
  return agent.id === 'default-agent';
}

/** Check if the agent supports plan execution (story-agent, normal-agent, etc.) */
function isExecutableAgent(agent: AgentResource): boolean {
  return agent.id === 'story-agent' || agent.id === 'normal-agent';
}

export async function runAgent(options: AgentRunOptions): Promise<AgentRunResult> {
  const { chatId, sequence, userPrompt, detailLog, downloadLog, agent, resources, modelOverride } = options;

  // Resolve the model to use: global override (highest priority) > agent's defaultModel > first allowed model
  const resolvedModelId = modelOverride || (await resolveModelForAgent(agent.allowedModels, agent.defaultModel));

  // Default agent: general Q&A mode with working directory context
  if (isDefaultAgent(agent)) {
    return runDefaultAgent(options, resolvedModelId);
  }

  // Build the planning prompt with available capabilities
  const planningPrompt = buildPlanningPrompt(agent, resources, userPrompt, resolvedModelId);

  // Call LLM for the plan
  const llmResponse = await callLLM({
    modelId: resolvedModelId,
    messages: [
      { role: 'system', content: planningPrompt.systemPrompt },
      { role: 'user', content: planningPrompt.userPrompt },
    ],
  });

  const planResponse = llmResponse.content;

  // Parse plan from LLM response
  const plan = parsePlan(agent.id, userPrompt, planResponse);

  // Execute the plan if this agent supports execution
  let finalResponse = planResponse;
  let executedSteps: Array<{ step: PlanStep; results: ToolExecResult[] }> = [];

  if (isExecutableAgent(agent) && plan.steps.length > 0) {
    const execResult = await executePlan(agent, plan, resources, resolvedModelId, userPrompt, options.onStreamChunk, options.abortSignal);
    finalResponse = execResult.finalContent;
    executedSteps = execResult.stepResults;
  }

  // Build trace nodes
  const traceNodes = buildPlanTrace(agent, plan, resources, executedSteps);

  // Build traces
  const simpleTrace = buildSimpleTrace(chatId, userPrompt, traceNodes, finalResponse);
  const detailTrace = detailLog
    ? buildDetailTrace(chatId, userPrompt, traceNodes, finalResponse)
    : undefined;

  // Save logs (download only if downloadLog is enabled)
  await saveLogs(chatId, sequence, simpleTrace, detailTrace, downloadLog);

  return { content: finalResponse, plan, simpleTrace, detailTrace };
}

/** Run the default agent in general Q&A mode with working directory context */
async function runDefaultAgent(options: AgentRunOptions, modelId: string): Promise<AgentRunResult> {
  const { chatId, sequence, userPrompt, detailLog, downloadLog, agent, workingDirectory } = options;

  const workingDir = workingDirectory || '';
  const contextDescription = workingDir
    ? `The current working directory context is: \`${workingDir}\`. Use this as your knowledge base when answering questions.`
    : 'No specific working directory is configured. Answer based on your general knowledge.';

  const systemPrompt = [
    `You are ${agent.name}. ${agent.description}`,
    `You are powered by the ${modelId} model.`,
    '',
    'You are a general-purpose assistant. Answer the user\'s questions directly and helpfully.',
    'You do NOT need to produce execution plans — just respond conversationally.',
    '',
    contextDescription,
    '',
    '## Tool Results',
    'The user may invoke tools by typing `/toolId args` in their prompt. When this happens,',
    'the tool is executed automatically and its result is appended to the prompt under a',
    '"## Tool Result: /toolId" section. Use this data to answer the user\'s question.',
    'If a tool result shows "❌ Failed", explain the error to the user and suggest how to fix it.',
    '',
    'Guidelines:',
    '- Be concise and helpful',
    '- If the working directory is set, prioritize context from that directory',
    '- If you don\'t know something, say so honestly',
    '- When tool results are present, base your answer primarily on that data',
  ].join('\n');

  const llmResponse = await callLLM({
    modelId,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  });

  const finalResponse = llmResponse.content;

  // Build a simple trace for the default agent
  const traceNodes: CallTraceNode[] = [
    {
      node_type: 'agent',
      node_name: agent.name,
      input: { prompt: userPrompt, workingDirectory: workingDir || '(global)' },
      output: { mode: 'general-qa' },
    },
  ];

  const simpleTrace = buildSimpleTrace(chatId, userPrompt, traceNodes, finalResponse);
  const detailTrace = detailLog
    ? buildDetailTrace(chatId, userPrompt, traceNodes, finalResponse)
    : undefined;

  await saveLogs(chatId, sequence, simpleTrace, detailTrace, downloadLog);

  // Return a minimal plan for the default agent
  const plan: Plan = {
    planId: `plan-${Date.now()}`,
    agentId: agent.id,
    userPrompt,
    steps: [],
    createdAt: new Date().toISOString(),
  };

  return { content: finalResponse, plan, simpleTrace, detailTrace };
}

/** Build a system + user prompt that asks the LLM to produce a plan */
function buildPlanningPrompt(
  agent: AgentResource,
  resources: Resource[],
  userPrompt: string,
  modelId: string
): { systemPrompt: string; userPrompt: string } {
  const tools = resources.filter((r): r is Tool => r.type === 'tool');
  const skills = resources.filter((r): r is Skill => r.type === 'skill');
  const workflows = resources.filter((r): r is Workflow => r.type === 'workflow');

  const capabilitySummary = [
    '## Available Tools',
    ...tools.map((t) => `- ${t.id}: ${t.name} — ${t.description}`),
    '',
    '## Available Skills',
    ...skills.map((s) => `- ${s.id}: ${s.name} — ${s.description} (tools: ${s.tools.join(', ')})`),
    '',
    '## Available Workflows',
    ...workflows.map((w) => `- ${w.id}: ${w.name} — ${w.description}`),
  ].join('\n');

  // Normal-agent-specific workflow guidance (i18n + update-template)
  const normalAgentGuidance = agent.id === 'normal-agent' ? [
    '',
    '## Normal Agent Workflow Selection',
    'Based on the user\'s prompt, determine which workflow to use:',
    '- Use **i18n-workflow** when the user wants to add internationalization/i18n entries (keywords: i18n, 国际化, 多语言, liquidbase, misc_dict)',
    '- Use **update-template-workflow** when the user wants to update email template configuration (keywords: template, 模板, email template, update template, 更新模板)',
    '',
    'For i18n-workflow, the user must provide these required fields:',
    '- jiraNo: Jira ticket key (e.g. VENUS-18477)',
    '- excelFile: Path to the Excel file (.xlsx/.xls) containing i18n data. This is the PRIMARY input — use it directly.',
    '',
    'Optional fields for i18n-workflow:',
    '- msg: Short camelCase description (e.g. fullNameConfig). If not provided or autoMsg:true is set, fetch the Jira ticket title and auto-generate a camelCase summary, then append "_Co-authored-by: Copilot"',
    '- branchType: feature (default) or hotfix',
    '- typeCode, dictCode, dictName, language, order: Only needed if NO excelFile is provided (manual entry mode)',
    '',
    'The i18n-workflow steps are:',
    '1. i18n-intake: Sync venus-misc repo, create branch {branchType}/{jiraNo}_Frank_{msg}',
    '2. i18n-liquibase-generate: Upload the Excel file (excelFile) to liquibase-ui at https://10.22.171.61/home, generate liquidbase XML, save to venus-misc changelog',
    '3. i18n-branch-submit: Commit with "{jiraNo} frank_addMisc{msg}_ai" and push (never force push)',
    '',
    'CRITICAL — msg auto-generation:',
    '- If autoMsg:true is present or msg is empty, use jira-fetch to get the ticket title',
    '- Convert the title to camelCase (e.g. "Add full name config" → "fullNameConfig")',
    '- Append "_Co-authored-by: Copilot" to the commit message trailer',
    '- The branch name uses the generated msg: {branchType}/{jiraNo}_Frank_{generatedMsg}',
    '',
    'For update-template-workflow, the user must provide these required fields:',
    '- jiraNo: Jira ticket key (e.g. MYNB-7454)',
    '- templateType: email or attachment (attachment covers pdf/html/docx)',
    '- templateCode: The template_code to add/update (e.g. CounterOffer_Letter_MHIT_EPF_Online)',
    '- region: Region code (e.g. PH, TH, MY)',
    '',
    'Optional fields for update-template-workflow:',
    '- msg: Short camelCase description (e.g. updateCounterOffer). If not provided or autoMsg:true is set, fetch the Jira ticket title and auto-generate a camelCase summary, then append "_Co-authored-by: Copilot"',
    '- branchType: feature (default) or hotfix — used as the branch prefix',
    '',
    'For update-template-workflow, target_file_full_name logic:',
    '- If templateType is "email": target_file_full_name = templateCode',
    '- If templateType is "attachment": query the DB (db-query-template-config) to look up target_file_full_name',
    '',
    'The update-template-workflow steps are:',
    '1. template-intake: Call branch-checkout with repoKey="venus-message-center" (NOT repoPath!), branchType={branchType}, jiraNo, msg, author="Frank". The tool auto-resolves the repo path from config.',
    '2. template-db-query: Call db-query-template-config with { "templateCode": "<code>" }. It queries the presit MC DB and returns { templateCode, targetFileFullName, templateType }. For email type, targetFileFullName = templateCode; for attachment type, use the DB result.',
    '3. template-liquibase-update: Call liquibase-email-template-update with { "templateCode": "<code>", "type": "email"|"attachment", "region": "<region>", "author": "Frank", "targetFileFullName": "<from step 2>" }. CRITICAL: use "type" not "templateType". The tool auto-saves liquidbase XML to venus-message-center changelog.',
    '4. template-branch-submit: Call git-commit-push-mc with { "jiraNo": "<ticket>", "msg": "<camelCase>" }. Commits and pushes.',
    '',
    'CRITICAL — branch-checkout usage:',
    '- ALWAYS use repoKey="venus-message-center" or repoKey="venus-misc", NEVER pass a raw repoPath',
    '- The tool resolves the actual filesystem path from agent-config.yml automatically',
    '- Do NOT guess or construct repo paths like /Users/.../workspace/... — use repoKey only',
    '- Auto-versioning: if a branch for the same jiraNo already exists, the tool automatically appends _v1, _v2, _v3... to the branch name. You do NOT need to handle versioning yourself — just pass the same msg and the tool figures it out.',
    '',
    'CRITICAL — liquibase-email-template-update parameter names:',
    '- Use "type" (not "templateType") for email vs attachment',
    '- Use "region" (not "regionCode") for the region code like MY, PH, TH',
    '- Use "author" (not "jiraNo" for author) — author is always "Frank"',
    '- "targetFileFullName" must come from the db-query-template-config result',
    '',
    'IMPORTANT SAFETY RULES:',
    '- NEVER force push branches — this could overwrite protected branches (presit, sit, uat, master)',
    '- Always create a new branch from presit, never work directly on protected branches',
    '- The branch name format is: {branchType}/{jiraNo}_Frank_{msg}',
    '- For i18n: commit message format is "{jiraNo} frank_addMisc{msg}_ai"',
    '- For update-template: commit message format is "{jiraNo} frank_updateTemplate{msg}_ai"',
  ].join('\n') : '';

  // Story-agent-specific workflow guidance
  const storyAgentGuidance = agent.id === 'story-agent' ? [
    '',
    '## Story Agent Workflow Selection',
    'Based on the user\'s prompt, determine which workflow to use:',
    '- Use **story-design** workflow when the user wants to design/plan an implementation (keywords: design, plan, 设计, 方案)',
    '- Use **story-review** workflow when the user wants to review code changes (keywords: review, check, 评审, 审查, 检查)',
    '',
    'For story-design:',
    '1. First use jira-fetch to get the ticket details (the user will provide a Jira number like NBID-4013)',
    '2. Analyze the requirements from the ticket description, comments, and linked tickets',
    '3. Design the implementation approach, referencing the codebases the user mentioned',
    '',
    'For story-review:',
    '1. First use jira-fetch to get the ticket details and acceptance criteria',
    '2. Use git-multi-repo-status to scan the specified repos for uncommitted changes',
    '3. Review the code diffs against the AC and produce P0/P1/P2/P3 findings',
    '',
    'Output format for story-design:',
    '- Requirement analysis (business context, AC, constraints)',
    '- Modification plan (affected modules, specific changes, data flow)',
    '- Risk assessment',
    '',
    'Output format for story-review — REQUIRED TEMPLATE, do NOT deviate:',
    '```',
    '## 改动概览',
    '<summary of changes>',
    '',
    '## Findings',
    '',
    '### P0 阻断',
    '<P0 issues or "无 P0 阻断">',
    '',
    '### P1 重要',
    '<P1 issues or "无 P1 重要问题">',
    '',
    '### P2 建议',
    '<P2 issues or "无 P2 建议">',
    '',
    '### P3 优化',
    '<P3 issues or "无 P3 优化">',
    '',
    '## 注意事项',
    '<observations, not defects>',
    '',
    '## 结论',
    '<可合入 / 需要修改 / 阻塞>',
    '```',
    'ABSOLUTE RULES:',
    '1. "## Findings" heading MUST appear. Never skip it. Never rename to "审查结论".',
    '2. ALL FOUR "### P0/P1/P2/P3" sub-headings MUST appear under "## Findings", even if empty.',
    '3. "## Findings" ONLY contains issues that NEED TO BE FIXED. Passing items go in "## 改动概览" or "## 注意事项".',
    '4. P0=阻断/功能缺陷 | P1=重要/有风险 | P2=建议/规范 | P3=优化',
    '5. Table: | File/Location | Description | AC Reference | Suggested Fix |',
    '6. Empty level: "无 P0 阻断" / "无 P1 重要问题" / "无 P2 建议" / "无 P3 优化"',
    '',
    'IMPORTANT — Output File Writing:',
    'After completing the design or review, you MUST write the output as a Markdown file using the output-writer skill (which uses fs-write-file):',
    '- For story-design: write to /Users/226838/Documents/company/project_agent/dailyWork/copilot-output/{jiraNo}/design.md',
    '- For story-review: write to /Users/226838/Documents/company/project_agent/dailyWork/copilot-output/{jiraNo}/review.md',
    '- The {jiraNo} is the Jira ticket key provided by the user (e.g. NBID-4013)',
    '- The fs-write-file tool auto-creates parent directories, so copilot-output/{jiraNo}/ will be created automatically',
    '- The file content should be a complete, well-formatted Markdown document with all sections from the workflow output',
  ].join('\n') : '';

  const isExecutable = isExecutableAgent(agent);
  const executionNote = isExecutable
    ? 'You are a planning agent. Your plan WILL be executed automatically — each step\'s tools will be called with real data. Produce a complete, actionable plan.'
    : 'You are a PLANNING-ONLY agent. You do NOT execute anything. Your job is to produce a structured execution plan in JSON format.';

  const systemPrompt = [
    `You are ${agent.name}. ${agent.description}`,
    `You are powered by the ${modelId} model.`,
    '',
    executionNote,
    '',
    capabilitySummary,
    storyAgentGuidance,
    normalAgentGuidance,
    '',
    '## Response Format',
    'Respond with a JSON plan object:',
    '```json',
    '{',
    '  "plan": [',
    '    { "stepId": "step-1", "skillId": "<skill id>", "toolIds": ["<tool id>"], "description": "<what this step does>" }',
    '  ],',
    '  "summary": "<brief explanation of the plan>"',
    '}',
    '```',
    '',
    'Rules:',
    '- Each step must reference a valid skillId from the available skills',
    '- Each step must list at least one toolId from the available tools',
    '- Steps should be ordered logically',
    '- Include a human-readable summary after the plan array',
  ].join('\n');

  return { systemPrompt, userPrompt };
}

/** Parse a Plan from the LLM response text */
function parsePlan(agentId: string, userPrompt: string, responseText: string): Plan {
  try {
    // Try to extract JSON block from markdown
    const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/);
    const jsonStr = jsonMatch ? jsonMatch[1] : responseText;
    const parsed = JSON.parse(jsonStr);

    const steps: PlanStep[] = (parsed.plan || []).map((s: Record<string, unknown>, i: number) => ({
      stepId: (s.stepId as string) || `step-${i + 1}`,
      skillId: (s.skillId as string) || '',
      toolIds: (s.toolIds as string[]) || [],
      description: (s.description as string) || '',
    }));

    return {
      planId: `plan-${Date.now()}`,
      agentId,
      userPrompt,
      steps,
      createdAt: new Date().toISOString(),
    };
  } catch {
    // Fallback: return a minimal plan
    return {
      planId: `plan-${Date.now()}`,
      agentId,
      userPrompt,
      steps: [
        {
          stepId: 'step-1',
          skillId: '',
          toolIds: [],
          description: 'Unable to parse plan — raw response returned',
        },
      ],
      createdAt: new Date().toISOString(),
    };
  }
}

/** Build trace nodes reflecting the plan structure, with execution results if available */
function buildPlanTrace(
  agent: AgentResource,
  plan: Plan,
  resources: Resource[],
  executedSteps?: Array<{ step: PlanStep; results: ToolExecResult[] }>
): CallTraceNode[] {
  const execMap = new Map<string, ToolExecResult[]>();
  if (executedSteps) {
    for (const es of executedSteps) {
      execMap.set(es.step.stepId, es.results);
    }
  }

  const agentNode: CallTraceNode = {
    node_type: 'agent',
    node_name: agent.name,
    input: { prompt: plan.userPrompt },
    output: { planId: plan.planId, stepCount: plan.steps.length },
    children: plan.steps.map((step) => {
      const skill = resources.find((r) => r.id === step.skillId) as Skill | undefined;
      const stepTools = step.toolIds
        .map((tid) => resources.find((r) => r.id === tid))
        .filter(Boolean) as Tool[];
      const stepResults = execMap.get(step.stepId);

      return {
        node_type: 'skill' as const,
        node_name: skill?.name || step.skillId,
        input: { stepId: step.stepId, description: step.description },
        output: stepResults
          ? { status: 'executed', toolResults: stepResults.map((r) => ({ toolId: r.toolId, success: r.success })) }
          : { status: 'planned' },
        children: stepTools.map((tool) => {
          const toolResult = stepResults?.find((r) => r.toolId === tool.id);
          return {
            node_type: 'tool' as const,
            node_name: tool.name,
            input: { toolId: tool.id },
            output: toolResult
              ? { status: 'executed', success: toolResult.success, data: toolResult.data, error: toolResult.error }
              : { status: 'planned' },
          };
        }),
      };
    }),
  };

  return [agentNode];
}

/** Server-side tool IDs that go through /api/email-agent/tool (emailAgent config section) */
const EMAIL_AGENT_TOOL_IDS = [
  'path-resolver', 'fs-read-file', 'fs-write-file', 'fs-copy-template',
  'fs-list-dir', 'word-parse', 'html-diff-compare', 'git-sync-branch',
  'git-diff-status', 'git-commit', 'git-push-branch', 'git-multi-repo-status',
];

/** Server-side tool IDs that go through /api/normal-agent/tool (full config with normalAgent section) */
const NORMAL_AGENT_TOOL_IDS = [
  'branch-checkout', 'db-query-template-config', 'liquibase-email-template-update',
  'git-commit-push-mc', 'git-sync-branch-venus', 'excel-prepare',
  'liquibase-upload', 'liquibase-generate', 'git-commit-push-venus',
];

/** All server-side tool IDs (for quick lookup) */
const ALL_SERVER_TOOL_IDS = new Set([...EMAIL_AGENT_TOOL_IDS, ...NORMAL_AGENT_TOOL_IDS]);

/** Call a tool — routes to server-side API or client-side executor as appropriate */
async function callToolAPI(toolId: string, input: Record<string, unknown>): Promise<ToolExecResult> {
  // Server-side tools: route to the correct API endpoint
  if (ALL_SERVER_TOOL_IDS.has(toolId)) {
    // Normal-agent tools need the full config (with normalAgent section)
    const apiPath = NORMAL_AGENT_TOOL_IDS.includes(toolId)
      ? '/api/normal-agent/tool'
      : '/api/email-agent/tool';

    try {
      const resp = await fetch(apiPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolId, input }),
      });
      const result = await resp.json();
      if (!result.success) {
        return { toolId, success: false, error: result.error };
      }
      return { toolId, success: true, data: result.data };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { toolId, success: false, error: message };
    }
  }

  // Client-side tools (e.g. jira-fetch): use the toolService executor
  // jira-fetch expects a plain ticket key string, not JSON
  let argsStr: string;
  if (toolId === 'jira-fetch') {
    argsStr = (input.jiraNo as string) || (input.ticketKey as string) || JSON.stringify(input);
  } else {
    argsStr = JSON.stringify(input);
  }
  const result = await executeTool(toolId, argsStr);
  if (!result.success) {
    return { toolId, success: false, error: result.error };
  }
  return { toolId, success: true, data: result.data };
}

/**
 * Execute a plan by running each step's tools sequentially.
 * After each step, the LLM determines the tool arguments based on the step description
 * and previous results. After all steps, the LLM produces a final natural-language summary.
 */
async function executePlan(
  agent: AgentResource,
  plan: Plan,
  resources: Resource[],
  modelId: string,
  userPrompt: string,
  onStreamChunk?: (chunk: string) => void,
  abortSignal?: AbortSignal
): Promise<{ finalContent: string; stepResults: Array<{ step: PlanStep; results: ToolExecResult[] }> }> {
  const stepResults: Array<{ step: PlanStep; results: ToolExecResult[] }> = [];
  const allResultsLog: string[] = [];

  const emit = (text: string) => {
    if (onStreamChunk) onStreamChunk(text);
  };

  const checkAborted = () => {
    if (abortSignal?.aborted) {
      throw new DOMException('Aborted by user', 'AbortError');
    }
  };

  checkAborted();
  emit(`📋 **执行计划** (共 ${plan.steps.length} 步)\n\n`);

  // Separate output-writer steps — they are handled automatically after summary generation
  const execSteps = plan.steps.filter((s) => s.skillId !== 'output-writer');
  const outputStep = plan.steps.find((s) => s.skillId === 'output-writer');
  const isReview = outputStep?.description.includes('review') || plan.steps.some((s) => s.skillId === 'code-review-findings');

  for (let i = 0; i < execSteps.length; i++) {
    checkAborted();
    const step = execSteps[i];
    emit(`### 步骤 ${i + 1}/${plan.steps.length}: ${step.description}\n`);

    // Ask the LLM to determine what tool arguments to use for this step
    const toolArgsPrompt = buildToolArgsPrompt(step, resources, userPrompt, allResultsLog);
    const argsResponse = await callLLM({
      modelId,
      messages: [
        { role: 'system', content: toolArgsPrompt.systemPrompt },
        { role: 'user', content: toolArgsPrompt.userPrompt },
      ],
    });

    // Parse the tool invocations from the LLM response
    const toolCalls = parseToolCalls(argsResponse.content, step.toolIds);
    const results: ToolExecResult[] = [];

    for (const tc of toolCalls) {
      emit(`⏳ 调用工具 \`${tc.toolId}\`...\n`);
      const result = await callToolAPI(tc.toolId, tc.input);
      results.push(result);
      if (result.success) {
        emit(`✅ \`${tc.toolId}\` 执行成功\n`);
      } else {
        emit(`❌ \`${tc.toolId}\` 执行失败: ${result.error}\n`);
      }
      allResultsLog.push(
        `Tool: ${tc.toolId}\nInput: ${JSON.stringify(tc.input)}\nResult: ${result.success ? JSON.stringify(result.data) : 'ERROR: ' + result.error}`
      );
    }

    if (toolCalls.length === 0) {
      emit(`⚠️ 未解析到有效的工具调用\n`);
    }

    stepResults.push({ step, results });
    emit('\n');
  }

  emit(`📝 **生成最终报告...**\n\n`);

  // Ask the LLM to produce a final natural-language summary
  const summaryPrompt = buildSummaryPrompt(agent, plan, allResultsLog, modelId);
  const summaryResponse = await callLLM({
    modelId,
    messages: [
      { role: 'system', content: summaryPrompt.systemPrompt },
      { role: 'user', content: summaryPrompt.userPrompt },
    ],
  });

  const finalContent = summaryResponse.content;
  emit(finalContent);

  // Auto-write output file if there's an output-writer step
  if (outputStep) {
    // Extract jiraNo from user prompt
    const jiraMatch = userPrompt.match(/\b([A-Z]{2,6}-\d{2,6})\b/);
    const jiraNo = jiraMatch ? jiraMatch[1] : 'unknown';
    const outputFileName = isReview ? 'review.md' : 'design.md';
    const outputPath = `/Users/226838/Documents/company/project_agent/dailyWork/copilot-output/${jiraNo}/${outputFileName}`;

    emit(`\n📄 **写入文件**: \`${outputPath}\`\n`);
    const writeResult = await callToolAPI('fs-write-file', { path: outputPath, content: finalContent });
    if (writeResult.success) {
      emit(`✅ 文件已保存到 \`${outputPath}\`\n`);
    } else {
      emit(`❌ 文件写入失败: ${writeResult.error}\n`);
    }

    // Add output-writer as an executed step
    stepResults.push({
      step: outputStep,
      results: [writeResult],
    });
  }

  return { finalContent, stepResults };
}

/** Build a prompt that asks the LLM to determine tool arguments for a step */
function buildToolArgsPrompt(
  step: PlanStep,
  resources: Resource[],
  userPrompt: string,
  previousResults: string[]
): { systemPrompt: string; userPrompt: string } {
  const toolDefs = step.toolIds
    .map((tid) => {
      const tool = resources.find((r) => r.id === tid) as Tool | undefined;
      if (!tool) return null;
      return `### ${tool.id}: ${tool.name}\n${tool.description}\nInput schema: ${JSON.stringify(tool.inputSchema)}`;
    })
    .filter(Boolean)
    .join('\n\n');

  const prevResultsText = previousResults.length > 0
    ? `\n## Previous Step Results\n${previousResults.join('\n\n')}`
    : '';

  const isOutputWriter = step.skillId === 'output-writer';
  const isReview = step.description.includes('review');
  const outputWriterInstructions = isOutputWriter
    ? [
        '',
        '⚠️  THIS IS THE FINAL OUTPUT STEP. You must generate the COMPLETE markdown document.',
        'The "content" field of fs-write-file must contain the FULL markdown document, not a summary.',
        'Based on ALL previous step results, synthesize a complete, well-structured markdown document.',
        isReview
          ? 'For review: follow the required template with ## 改动概览, ## Findings (with ### P0/P1/P2/P3), ## 注意事项, ## 结论.'
          : 'For design: include ## 需求分析, ## 修改方案, ## 风险评估.',
        'Extract the Jira ticket key (jiraNo) from the user prompt to construct the output path.',
        'The output path MUST be: /Users/226838/Documents/company/project_agent/dailyWork/copilot-output/{jiraNo}/' + (isReview ? 'review.md' : 'design.md'),
      ].join('\n')
    : '';

  const systemPrompt = [
    'You are a tool-calling assistant. Your job is to determine the exact input arguments for tools.',
    'Respond ONLY with a JSON array of tool calls. Each tool call must have "toolId" and "input" fields.',
    '',
    '## Available Tools for this Step',
    toolDefs,
    outputWriterInstructions,
    '',
    '## Response Format',
    '```json',
    '[',
    '  { "toolId": "<tool id>", "input": { "key": "value" } }',
    ']',
    '```',
    '',
    'Rules:',
    '- Only use tools listed in the step\'s toolIds',
    '- Use information from the user prompt and previous results to fill in arguments',
    '- For jira-fetch: input is { "jiraNo": "<ticket key>" } — extract the Jira ticket key from the user prompt (e.g. "MYNB-7385", "NBID-4013", "MDLHK-3090")',
    '- For branch-checkout: input is { "repoKey": "venus-misc" | "venus-message-center", "branchType": "feature" | "hotfix", "jiraNo": "<ticket>", "msg": "<camelCase>", "author": "Frank" }. CRITICAL: always use repoKey, NEVER repoPath. The tool resolves the actual filesystem path from config automatically. For update-template workflow use repoKey="venus-message-center", for i18n workflow use repoKey="venus-misc".',
    '- For db-query-template-config: input is { "templateCode": "<code>" }. Queries the presit MC database (venus_mc.mc_crpd_template_config) and returns { templateCode, targetFileFullName, templateType }. The DB config is read from agent-config.yml automatically.',
    '- For liquibase-email-template-update: input is { "templateCode": "<code>", "type": "email" | "attachment", "region": "<region code e.g. MY, PH, TH>", "author": "Frank", "targetFileFullName": "<from db-query-template-config result>" }. CRITICAL: use "type" not "templateType". The "targetFileFullName" MUST come from the db-query-template-config result. For email type, targetFileFullName is the same as templateCode. Saves liquidbase XML to venus-message-center changelog automatically.',
    '- For git-commit-push-mc: input is { "jiraNo": "<ticket>", "msg": "<camelCase>" }. Commits all changes in venus-message-center with message "{jiraNo} frank_updateTemplate{msg}_ai" and pushes the current branch. Never force pushes.',
    '- For git-commit-push-venus: input is { "jiraNo": "<ticket>", "msg": "<camelCase>" }. Commits all changes in venus-misc with message "{jiraNo} frank_addMisc{msg}_ai" and pushes the current branch. Never force pushes.',
    '- For liquibase-upload: input is { "excelPath": "<absolute path to Excel file>" }. Uploads Excel to liquibase-ui.',
    '- For liquibase-generate: input is { "typeCode": "<code>", "dictCode": "<code>", "dictName": "<name>", "language": "en-US" | "ja-JP" | "th-TH", "order": "<optional>" }. Generates liquidbase XML and saves to venus-misc changelog.',
    '- For excel-prepare: input is { "typeCode": "<code>", "dictCode": "<code>", "dictName": "<name>", "language": "en-US" | "ja-JP" | "th-TH", "order": "<optional>" }. Prepares Excel file from template.',
    '- For git-multi-repo-status: input is { "repos": [{ "path": "<absolute path>", "baseBranch": "<branch>" }], "includeDiff": true }. Default baseBranch is "presit", except for email-template which uses "master". Repo paths are under /Users/226838/Documents/company/',
    '- For fs-read-file: input is { "path": "<absolute file path>" }',
    '- For fs-write-file: input is { "path": "<absolute file path>", "content": "<markdown content>" }. CRITICAL: The path MUST be /Users/226838/Documents/company/project_agent/dailyWork/copilot-output/{jiraNo}/design.md (for design) or /Users/226838/Documents/company/project_agent/dailyWork/copilot-output/{jiraNo}/review.md (for review). Extract {jiraNo} from the user prompt — it is the Jira ticket key like MDLHK-3090 or MYNB-7385. The "content" must be the COMPLETE markdown output, not a summary.',
    '- For fs-list-dir: input is { "path": "<absolute directory path>" }',
  ].join('\n');

  const userPromptText = [
    `## Step Description\n${step.description}`,
    '',
    `## User's Original Prompt\n${userPrompt}`,
    prevResultsText,
    '',
    isOutputWriter
      ? 'Generate the COMPLETE markdown document content and call fs-write-file to save it. Respond with a JSON array containing one tool call.'
      : 'Determine the tool calls for this step. Respond with a JSON array.',
  ].join('\n');

  return { systemPrompt, userPrompt: userPromptText };
}

/** Parse tool calls from LLM response */
function parseToolCalls(response: string, allowedToolIds: string[]): Array<{ toolId: string; input: Record<string, unknown> }> {
  // Strategy 1: Try to extract JSON from code blocks
  const jsonMatch = response.match(/```json\s*([\s\S]*?)\s*```/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1]);
      const calls = Array.isArray(parsed) ? parsed : [parsed];
      return calls
        .filter((c: { toolId: string }) => allowedToolIds.includes(c.toolId))
        .map((c: { toolId: string; input: Record<string, unknown> }) => ({
          toolId: c.toolId,
          input: c.input || {},
        }));
    } catch {
      // JSON parse failed, fall through to strategy 2
    }
  }

  // Strategy 2: Try to parse the raw response as JSON
  try {
    const parsed = JSON.parse(response);
    const calls = Array.isArray(parsed) ? parsed : [parsed];
    return calls
      .filter((c: { toolId: string }) => allowedToolIds.includes(c.toolId))
      .map((c: { toolId: string; input: Record<string, unknown> }) => ({
        toolId: c.toolId,
        input: c.input || {},
      }));
  } catch {
    // JSON parse failed, fall through to strategy 3
  }

  // Strategy 3: For fs-write-file, try to extract path and content using regex
  // This handles cases where the LLM embeds markdown in JSON without proper escaping
  if (allowedToolIds.includes('fs-write-file')) {
    const pathMatch = response.match(/"path"\s*:\s*"([^"]+)"/);
    if (pathMatch) {
      const filePath = pathMatch[1];
      // Extract content: everything between "content": " and the closing "}]
      // Use a more robust approach: find "content" key and extract everything after it
      const contentMatch = response.match(/"content"\s*:\s*"([\s\S]*?)"\s*\}\s*\]/);
      if (contentMatch) {
        return [{
          toolId: 'fs-write-file',
          input: { path: filePath, content: contentMatch[1].replace(/\\"/g, '"').replace(/\\n/g, '\n') },
        }];
      }
      // Try alternative: content might be the rest after "content":
      const contentAltMatch = response.match(/"content"\s*:\s*"([\s\S]+)$/);
      if (contentAltMatch) {
        let content = contentAltMatch[1];
        // Remove trailing "}] or "}]
        content = content.replace(/"\s*\}\s*\]\s*$/, '').replace(/\\"/g, '"').replace(/\\n/g, '\n');
        return [{
          toolId: 'fs-write-file',
          input: { path: filePath, content },
        }];
      }
    }
  }

  return [];
}

/** Build a prompt that asks the LLM to produce a final summary from all tool results */
function buildSummaryPrompt(
  agent: AgentResource,
  plan: Plan,
  allResultsLog: string[],
  modelId: string
): { systemPrompt: string; userPrompt: string } {
  const isReview = plan.steps.some((s) => s.skillId === 'code-review-findings');
  const isDesign = plan.steps.some((s) => s.skillId === 'codebase-design');

  const formatRequirements: string[] = [];
  if (isReview) {
    formatRequirements.push(
      '## REQUIRED OUTPUT TEMPLATE — You MUST follow this exact structure. Do NOT deviate.',
      '',
      'Your entire response must follow this template:',
      '',
      '```',
      '## 改动概览',
      '<summary of changes, tables, analysis of what was changed>',
      '',
      '## Findings',
      '',
      '### P0 阻断',
      '<P0 issues table, or "无 P0 阻断" if none>',
      '',
      '### P1 重要',
      '<P1 issues table, or "无 P1 重要问题" if none>',
      '',
      '### P2 建议',
      '<P2 issues table, or "无 P2 建议" if none>',
      '',
      '### P3 优化',
      '<P3 issues table, or "无 P3 优化" if none>',
      '',
      '## 注意事项',
      '<observations that are NOT defects>',
      '',
      '## 结论',
      '<可合入 / 需要修改 / 阻塞>',
      '```',
      '',
      'ABSOLUTE RULES — VIOLATION IS UNACCEPTABLE:',
      '1. The heading "## Findings" MUST appear. Never skip it. Never rename it to "审查结论" or anything else.',
      '2. Under "## Findings", ALL FOUR sub-headings "### P0 阻断", "### P1 重要", "### P2 建议", "### P3 优化" MUST appear, even if empty.',
      '3. "## Findings" ONLY contains issues that NEED TO BE FIXED. Passing/correct items go in "## 改动概览" or "## 注意事项".',
      '4. P0 = 功能性缺陷无法完成需求必须修改 | P1 = 有风险强烈建议修改 | P2 = 规范/命名/注释建议修改 | P3 = 优化建议',
      '5. Table format for each level: | File/Location | Description | AC Reference | Suggested Fix |',
      '6. Empty level: write "无 P0 阻断" / "无 P1 重要问题" / "无 P2 建议" / "无 P3 优化"',
    );
  } else if (isDesign) {
    formatRequirements.push(
      '## Design Output Format (REQUIRED)',
      'Your response MUST include these sections in order:',
      '1. **需求分析** — Business context, AC, constraints, dependencies',
      '2. **修改方案** — Affected modules, specific changes, data flow, API changes',
      '3. **风险评估** — Risk assessment and edge cases',
    );
  }

  const systemPrompt = [
    `You are ${agent.name}. ${agent.description}`,
    `You are powered by the ${modelId} model.`,
    '',
    'You have just executed a plan and collected tool results. Your job is to produce a clear,',
    'well-structured natural-language summary of what was done and what was found.',
    '',
    ...formatRequirements,
    '',
    'Format your response in Markdown for readability.',
  ].join('\n');

  const userPrompt = [
    `## Plan Summary\n${plan.steps.map((s) => `- ${s.stepId}: ${s.description}`).join('\n')}`,
    '',
    '## Tool Execution Results',
    ...allResultsLog.map((r, i) => `### Result ${i + 1}\n${r}`),
    '',
    'Produce a final summary of the execution following the required format above.',
  ].join('\n');

  return { systemPrompt, userPrompt };
}
