import yaml from 'js-yaml';
import type { AppConfig, LLMConfig, LLMProvider, LLMModel, ModelConfig } from '../types';

let cachedModelConfig: ModelConfig | null = null;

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
  return resolveEnvPlaceholders(raw) as AppConfig;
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
 * Resolve ${ENV_VAR} placeholders in config values using Vite environment variables.
 * Only VITE_ prefixed variables are exposed by Vite to the client.
 */
function resolveEnvPlaceholders(obj: unknown): unknown {
  if (typeof obj === 'string') {
    return obj.replace(/\$\{(\w+)\}/g, (_, name: string) => {
      const viteKey = `VITE_${name}`;
      return (import.meta.env as Record<string, string>)[viteKey] ?? `\${${name}}`;
    });
  }
  if (Array.isArray(obj)) {
    return obj.map(resolveEnvPlaceholders);
  }
  if (obj && typeof obj === 'object') {
    const resolved: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      resolved[key] = resolveEnvPlaceholders(value);
    }
    return resolved;
  }
  return obj;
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
  cachedModelConfig = resolveEnvPlaceholders(raw) as ModelConfig;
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
