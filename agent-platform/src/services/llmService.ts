import { loadConfig, loadModelConfig, getProviderForModel, getDefaultModel, getProvider, getModel } from './configService';
import type { LLMProvider } from '../types';

export interface LLMRequest {
  modelId?: string;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  stream?: boolean;
}

export interface LLMResponse {
  content: string;
  model: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
}

export interface LLMConnectivityResult {
  ok: boolean;
  modelId: string;
  providerName: string;
  message: string;
  durationMs: number;
}

// ---------------------------------------------------------------------------
// GitHub Copilot support
//
// Copilot does not accept a long-lived API key directly: the configured
// `token` (a GitHub PAT with Copilot access) is exchanged for a short-lived
// bearer token + API base URL via GitHub's internal token endpoint. The
// exchanged session is cached per-provider until it is close to expiring.
// ---------------------------------------------------------------------------

const COPILOT_TOKEN_URL = 'https://api.github.com/copilot_internal/v2/token';
const COPILOT_EDITOR_VERSION = 'vscode/1.95.0';
const COPILOT_INTEGRATION_ID = 'vscode-chat';

interface CopilotSession {
  bearer: string;
  apiBase: string;
  expiresAt: number; // epoch seconds
}

const copilotSessionCache = new Map<string, CopilotSession>();

async function getCopilotSession(provider: LLMProvider): Promise<CopilotSession> {
  const cached = copilotSessionCache.get(provider.name);
  const now = Date.now() / 1000;
  if (cached && cached.expiresAt - 60 > now) return cached;

  if (!provider.token) {
    throw new Error(`Provider "${provider.name}" is type "copilot" but has no token configured`);
  }

  const resp = await fetch(COPILOT_TOKEN_URL, {
    headers: {
      Authorization: `token ${provider.token}`,
      Accept: 'application/json',
      'User-Agent': 'GithubCopilotChat/0.26.7',
      'Editor-Version': COPILOT_EDITOR_VERSION,
    },
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Failed to exchange GitHub Copilot token: ${resp.status} - ${text}`);
  }
  const data = await resp.json();
  const session: CopilotSession = {
    bearer: data.token,
    apiBase: data.endpoints?.api || 'https://api.githubcopilot.com',
    expiresAt: data.expires_at ?? now + 25 * 60,
  };
  copilotSessionCache.set(provider.name, session);
  return session;
}

async function buildRequest(
  provider: LLMProvider,
  modelId: string,
  messages: LLMRequest['messages'],
  stream: boolean
): Promise<{ url: string; headers: Record<string, string>; body: string }> {
  if (provider.type === 'copilot') {
    const session = await getCopilotSession(provider);
    return {
      url: `${session.apiBase}/chat/completions`,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.bearer}`,
        'Editor-Version': COPILOT_EDITOR_VERSION,
        'Copilot-Integration-Id': COPILOT_INTEGRATION_ID,
      },
      body: JSON.stringify({ model: modelId, messages, stream }),
    };
  }

  // Default: generic OpenAI-compatible endpoint
  if (!provider.baseUrl || !provider.apiKey) {
    throw new Error(`Provider "${provider.name}" is missing baseUrl/apiKey`);
  }
  return {
    url: `${provider.baseUrl}/chat/completions`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({ model: modelId, messages, stream }),
  };
}

export async function callLLM(request: LLMRequest): Promise<LLMResponse> {
  const config = await loadConfig();
  const modelId = request.modelId || getDefaultModel(config)?.id;
  if (!modelId) throw new Error('No model configured');

  const provider = getProviderForModel(config, modelId);
  if (!provider) throw new Error(`Provider not found for model: ${modelId}`);

  const { url, headers, body } = await buildRequest(provider, modelId, request.messages, false);
  const response = await fetch(url, { method: 'POST', headers, body });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM API error: ${response.status} - ${errorText}`);
  }

  const data = await response.json();
  return {
    content: data.choices?.[0]?.message?.content || '',
    model: data.model || modelId,
    usage: data.usage
      ? {
          promptTokens: data.usage.prompt_tokens,
          completionTokens: data.usage.completion_tokens,
        }
      : undefined,
  };
}

export async function* streamLLM(request: LLMRequest): AsyncGenerator<string, void, unknown> {
  const config = await loadConfig();
  const modelId = request.modelId || getDefaultModel(config)?.id;
  if (!modelId) throw new Error('No model configured');

  const provider = getProviderForModel(config, modelId);
  if (!provider) throw new Error(`Provider not found for model: ${modelId}`);

  const { url, headers, body } = await buildRequest(provider, modelId, request.messages, true);
  const response = await fetch(url, { method: 'POST', headers, body });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM API error: ${response.status} - ${errorText}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('No response body');

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data: ')) continue;
      const data = trimmed.slice(6);
      if (data === '[DONE]') return;

      try {
        const parsed = JSON.parse(data);
        const content = parsed.choices?.[0]?.delta?.content;
        if (content) yield content;
      } catch {
        // skip unparseable chunks
      }
    }
  }
}

/**
 * Minimal unit test for a single model: sends a trivial "ping" message and
 * verifies the provider returns a well-formed chat-completion response.
 * Used by the Studio "Test Connection" button and mirrors the logic the
 * `sync-llm-config` script uses before a model is exposed to the app.
 */
export async function testModelConnectivity(modelId: string): Promise<LLMConnectivityResult> {
  const started = Date.now();

  // Prefer the full model-config.json catalog (covers models not yet synced
  // into agent-config.yml) so the button can test newly added models too;
  // fall back to the runtime agent-config.yml config.
  const catalog = await loadModelConfig().catch(() => undefined);
  const catalogModel = catalog ? getModel(catalog, modelId) : undefined;
  let effectiveProvider = catalogModel ? getProvider(catalog!, catalogModel.provider) : undefined;

  if (!effectiveProvider) {
    const config = await loadConfig().catch(() => undefined);
    effectiveProvider = config ? getProviderForModel(config, modelId) : undefined;
  }
  const providerName = effectiveProvider?.name || 'unknown';

  try {
    if (!effectiveProvider) {
      throw new Error(`Provider not found for model: ${modelId}`);
    }
    const { url, headers, body } = await buildRequest(
      effectiveProvider,
      modelId,
      [{ role: 'user', content: 'ping' }],
      false
    );
    const fullBody = JSON.stringify({ ...JSON.parse(body), max_tokens: 16 });
    const response = await fetch(url, { method: 'POST', headers, body: fullBody });
    const durationMs = Date.now() - started;
    if (!response.ok) {
      const text = await response.text();
      return { ok: false, modelId, providerName, message: `HTTP ${response.status}: ${text.slice(0, 300)}`, durationMs };
    }
    const data = await response.json();
    if (!Array.isArray(data.choices) || data.choices.length === 0) {
      return { ok: false, modelId, providerName, message: 'Response had no choices', durationMs };
    }
    return { ok: true, modelId, providerName, message: 'OK', durationMs };
  } catch (error) {
    return {
      ok: false,
      modelId,
      providerName,
      message: error instanceof Error ? error.message : 'Unknown error',
      durationMs: Date.now() - started,
    };
  }
}
