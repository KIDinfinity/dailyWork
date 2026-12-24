import yaml from 'js-yaml';
import type { AppConfig, LLMConfig, LLMProvider, LLMModel, ModelConfig } from '../types';

let cachedModelConfig: ModelConfig | null = null;

/**
 * Resolve ${ENV_VAR} placeholders in a string value using Vite env vars.
 * Falls back to the original value if the env var is not set.
 */
function resolveEnvPlaceholder(value: string, env: Record<string, string>): string {
  return value.replace(/\$\{(\w+)\}/g, (_, name) => env[name] ?? `\${${name}}`);
}

/**
 * Load the aggregated configuration from agent-config.yml.
 * Always re-fetches from the server (no caching) so config changes take effect
 * immediately without requiring a dev-server restart.
 */
export async function loadAppConfig(): Promise<AppConfig> {
  const response = await fetch('/agent-config.yml', { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Failed to load config: ${response.statusText}`);
  }
  const yamlText = await response.text();
  const raw = yaml.load(yamlText) as AppConfig;
  const env = import.meta.env as Record<string, string>;

  // Inject secrets from VITE_ env vars into llm providers
  if (raw.llm) {
    const apiKey = env.VITE_AZURE_API_KEY;
    const githubPat = env.VITE_GITHUB_PAT;
    raw.llm.providers = raw.llm.providers.map((p) => {
      const patched = { ...p };
      if (apiKey && (!p.apiKey || p.apiKey.startsWith('$'))) {
        patched.apiKey = apiKey;
      }
      if (githubPat && (!p.token || p.token.startsWith('$'))) {
        patched.token = githubPat;
      }
      return patched;
    });
  }

  // Inject Jira API token from env
  if (raw.jira?.apiToken) {
    raw.jira.apiToken = resolveEnvPlaceholder(raw.jira.apiToken, env);
  }

  // Inject GitLab API token from env
  if (raw.gitlab?.apiToken) {
    raw.gitlab.apiToken = resolveEnvPlaceholder(raw.gitlab.apiToken, env);
  }

  return raw;
}

/**
 * Convenience: load just the LLM config portion.
 */
export async function loadConfig(): Promise<LLMConfig> {
  const appConfig = await loadAppConfig();
  return appConfig.llm;
}

export function getProvider(config: LLMConfig, name: string): LLMProvider | undefined {
  return config.providers.find((p) => p.name === name);
}

export function getModel(config: LLMConfig, modelId: string): LLMModel | undefined {
  return config.models.find((m) => m.id === modelId);
}

export function getProviderForModel(config: LLMConfig, modelId: string): LLMProvider | undefined {
  const model = getModel(config, modelId);
  if (!model) return undefined;
  return getProvider(config, model.provider);
}

export function getDefaultModel(config: LLMConfig): LLMModel | undefined {
  return config.models[0];
}

/**
 * Get the configured working directory for the default agent context.
 * Returns empty string if not set (global context).
 */
export async function getWorkingDirectory(): Promise<string> {
  const appConfig = await loadAppConfig();
  return appConfig.workingDirectory || '';
}

/**
 * Inject secrets from Vite environment variables into provider configs.
 * apiKey and token are stored in .env (VITE_ prefixed) and never committed.
 */
function injectSecrets(config: ModelConfig): ModelConfig {
  const apiKey = (import.meta.env as Record<string, string>).VITE_AZURE_API_KEY;
  const githubPat = (import.meta.env as Record<string, string>).VITE_GITHUB_PAT;
  return {
    ...config,
    providers: config.providers.map((p) => {
      const patched = { ...p };
      if (apiKey && (!p.apiKey || p.apiKey.startsWith('$'))) {
        patched.apiKey = apiKey;
      }
      if (githubPat && (!p.token || p.token.startsWith('$'))) {
        patched.token = githubPat;
      }
      return patched;
    }),
  };
}

/**
 * Load the model configuration from model-config.json.
 * This defines all available models and providers.
 */
export async function loadModelConfig(): Promise<ModelConfig> {
  if (cachedModelConfig) return cachedModelConfig;

  const response = await fetch('/config/model-config.json');
  if (!response.ok) {
    throw new Error(`Failed to load model config: ${response.statusText}`);
  }
  const raw = await response.json();
  cachedModelConfig = injectSecrets(raw as ModelConfig);
  return cachedModelConfig!;
}

/**
 * Get the list of all available model IDs.
 */
export async function getAvailableModelIds(): Promise<string[]> {
  const config = await loadModelConfig();
  return config.models.map((m) => m.id);
}

/** Providers with only their own models attached — used for provider → model cascading pickers. */
export interface ProviderWithModels extends LLMProvider {
  models: LLMModel[];
}

/**
 * Group the model catalog by provider, for UIs that first ask the user to pick
 * a provider and then narrow the model list down to that provider's models.
 */
export async function getProvidersWithModels(): Promise<ProviderWithModels[]> {
  const config = await loadModelConfig();
  return config.providers.map((p) => ({
    ...p,
    models: config.models.filter((m) => m.provider === p.name),
  }));
}

/**
 * Get the models that an agent is allowed to use.
 * If the agent has no allowedModels, all models are available.
 */
export async function getAllowedModelsForAgent(
  agentAllowedModels: string[] | undefined
): Promise<LLMModel[]> {
  const config = await loadModelConfig();
  if (!agentAllowedModels || agentAllowedModels.length === 0) {
    return config.models;
  }
  return config.models.filter((m) => agentAllowedModels.includes(m.id));
}

/**
 * Resolve the effective model ID for an agent.
 * Uses the agent's preferred model if allowed, otherwise falls back to the first allowed model.
 */
export async function resolveModelForAgent(
  agentAllowedModels: string[] | undefined,
  preferredModelId?: string
): Promise<string> {
  const allowed = await getAllowedModelsForAgent(agentAllowedModels);
  if (allowed.length === 0) {
    throw new Error('No models available for this agent');
  }
  // If a preferred model is specified and allowed, use it
  if (preferredModelId && allowed.some((m) => m.id === preferredModelId)) {
    return preferredModelId;
  }
  // Otherwise use the first allowed model
  return allowed[0].id;
}
