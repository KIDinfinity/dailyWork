// ========== LLM Config Types ==========
/**
 * `openai`  — generic OpenAI-compatible REST endpoint (baseUrl + apiKey Bearer auth).
 * `copilot` — GitHub Copilot. Auth uses a GitHub personal access token (`token`) which is
 *             exchanged at runtime for a short-lived Copilot API token; no `baseUrl`/`apiKey` needed.
 */
export type LLMProviderType = 'openai' | 'anthropic' | 'local' | 'copilot';

export interface LLMProvider {
  name: string;
  type: LLMProviderType;
  /** Required for `openai`/`anthropic`/`local` providers. */
  baseUrl?: string;
  /** Required for `openai`/`anthropic`/`local` providers. */
  apiKey?: string;
  /** Required for `copilot` providers — a GitHub personal access token with Copilot access. */
  token?: string;
  /** Human-friendly label shown in provider pickers (falls back to `name`). */
  label?: string;
}

export interface LLMModel {
  id: string;
  provider: string;
  /** Result of the last minimal connectivity test run by `scripts/sync-llm-config.mjs`. */
  verified?: boolean;
  /** ISO timestamp of the last connectivity test. */
  lastTestedAt?: string;
  /** Error message from the last failed connectivity test, if any. */
  lastError?: string;
}

export interface LLMConfig {
  providers: LLMProvider[];
  models: LLMModel[];
}

/** Standalone model configuration (from model-config.json) */
export interface ModelConfig {
  providers: LLMProvider[];
  models: LLMModel[];
}

// ========== GitLab Config ==========
export interface GitLabConfig {
  baseUrl: string;
  apiToken: string;
  sshKeyComment?: string;
  sshKeyPath?: string;
  defaultBaseBranch?: string;
}

// ========== Jira Config ==========
export interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
  groupUrl?: string;
}

// ========== Database Config ==========
export interface DbConfig {
  environmentsConfigPath?: string;
  readOnlyWarning?: string;
}

// ========== Paths Config ==========
export interface PathsConfig {
  owbReposCsv?: string;
  mysqlEnvironmentsJson?: string;
  lessonLearnJson?: string;
  optimizationProposalsMd?: string;
  codebaseDocsDir?: string;
  copilotOutDir?: string;
  logsDir?: string;
}

// ========== Email Agent Config ==========
export interface EmailAgentConfig {
  emailTemplatePath: string;
  emailRootPath: string;
  attachmentRootPath: string;
  templateBasePath: string;
  templateRenderPath: string;
  regions: string[];
  branchAuthor: string;
  baseBranch: string;
}

// ========== Default Context Config ==========
export interface DefaultContextConfig {
  primaryProjectPath?: string;
  note?: string;
}

// ========== Agent Defaults Config ==========
export interface AgentDefaultsConfig {
  baseBranch?: string;
  attachmentRetentionDays?: number;
  kbDocCount?: number;
  learningsFilename?: string;
  projectMemoryMaxEntriesBeforeConsolidation?: number;
  expectedKbFiles?: string[];
}

// ========== Aggregated App Config (from agent-config.yml) ==========
export interface AppConfig {
  llm: LLMConfig;
  gitlab: GitLabConfig;
  jira: JiraConfig;
  db?: DbConfig;
  paths?: PathsConfig;
  emailAgent?: EmailAgentConfig;
  defaultContext?: DefaultContextConfig;
  agentDefaults?: AgentDefaultsConfig;
  workingDirectory: string;
}

// ========== Chat Types ==========
export interface Chat {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  trace?: CallTrace;
  detailTrace?: CallTrace;
  /** Pending confirmation data — when set, the UI shows confirm/cancel buttons */
  confirmData?: {
    skillId: string;
    title: string;
    htmlPreviews: Array<{ templateCode: string; html: string }>;
    /** Internal: resolve function called when user confirms or cancels */
    _resolve?: (confirmed: boolean) => void;
  };
}

// ========== Call Trace Types ==========
export type NodeType = 'agent' | 'workflow' | 'skill' | 'tool';

export interface CallTraceNode {
  node_type: NodeType;
  node_name: string;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  children?: CallTraceNode[];
}

export interface CallTrace {
  chat_id: string;
  timestamp: string;
  mode: 'simple' | 'detail';
  user_prompt: string;
  trace: CallTraceNode[];
  final_response: string;
}

// ========== Resource Types (Tool/Skill/Workflow/Agent) — PRD Schema ==========
export type ResourceType = 'tool' | 'skill' | 'workflow' | 'agent';

/** Tool: atomic capability with input/output schemas */
export interface Tool {
  id: string;
  type: 'tool';
  name: string;
  description: string;
  inputSchema: Record<string, string>;
  outputSchema: Record<string, string>;
}

/** Skill: groups tools together */
export interface Skill {
  id: string;
  type: 'skill';
  name: string;
  description: string;
  tools: string[]; // tool IDs
  /** If true, this skill pauses execution and waits for user confirmation before proceeding */
  needConfirm?: boolean;
}

/** Workflow: ordered steps referencing skills */
export interface WorkflowStep {
  id: string;
  skillId: string;
  description: string;
}

export interface Workflow {
  id: string;
  type: 'workflow';
  name: string;
  description: string;
  steps: WorkflowStep[];
}

/** A single field in an agent's run-time input form (see email-agent.json for an example). */
export interface AgentInputField {
  name: string;
  label: string;
  /** 'select' renders a dropdown using `options`; 'tags' renders a tag-style multi-value input (freeform, no fixed options); 'string' maps to a plain input; 'textarea' renders a multi-line text area; 'file' renders a file picker button. */
  type: 'string' | 'select' | 'tags' | 'textarea' | 'file';
  required: boolean;
  /** Shown as helper text under the form field. */
  description?: string;
  /** Required when type is 'select'. */
  options?: string[];
  /** Pre-filled default value. */
  default?: string;
  /** When true, the select field allows multiple selections. Only applies to type 'select'. */
  multiple?: boolean;
  /** When true and type is 'select', options are loaded dynamically from a data source (e.g. repo list). */
  dynamicOptions?: boolean;
  /** When type is 'file', accepted file extensions (e.g. ['.xlsx', '.xls']). */
  accept?: string;
  /** When set, this field only appears when the selected workflow matches this ID. */
  workflowId?: string;
}

/** Agent: planning-only, references available tools/skills/workflows */
export interface AgentResource {
  id: string;
  type: 'agent';
  name: string;
  description: string;
  availableTools: string[];
  availableSkills: string[];
  availableWorkflows: string[];
  /** Model IDs this agent is allowed to use. If empty/undefined, all models are available. */
  allowedModels?: string[];
  /** The default model ID to use for this agent. Must be in allowedModels. */
  defaultModel?: string;
  /**
   * Structured run-time input form definition. When present, Assets' "Run" action
   * renders a validated form (required fields enforced) instead of a free-text prompt.
   */
  inputFields?: AgentInputField[];
}

export type Resource = Tool | Skill | Workflow | AgentResource;

// ========== Plan Types (planning output contract) ==========
export interface PlanStep {
  stepId: string;
  skillId: string;
  toolIds: string[];
  description: string;
}

export interface Plan {
  planId: string;
  agentId: string;
  userPrompt: string;
  steps: PlanStep[];
  createdAt: string;
}

// ========== Log Types ==========
export interface LogEntry {
  chatId: string;
  sequence: number;
  simpleLog: CallTrace;
  detailLog?: CallTrace;
}
