#!/usr/bin/env node
/**
 * sync-llm-config.mjs
 *
 * Single source of truth for LLM provider/model configuration is
 * `dailyWork/llmConfig.json`. This script:
 *   1. Reads that file.
 *   2. Runs a minimal connectivity test (one "ping" chat-completion call)
 *      against every configured model, for every provider (including
 *      auto-discovering GitHub Copilot's available models).
 *   3. Only models that pass the test are written into the files the app
 *      actually reads at runtime:
 *        - agent-platform/public/config/model-config.json (+ config/ mirror)
 *        - the `llm:` section of agent-platform/public/agent-config.yml (+ config/ mirror)
 *   4. Prints a pass/fail report for every model that was attempted, and
 *      writes the same report to agent-platform/runtime/sync-llm-report.json.
 *
 * Run with: `npm run sync-llm` (from agent-platform/) or
 *           `node scripts/sync-llm-config.mjs`
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..');
const SOURCE_CONFIG_PATH = path.join(REPO_ROOT, 'llmConfig.json');

// Load .env file into process.env (no external dependencies needed)
try {
  const envPath = path.join(APP_ROOT, '.env');
  const envContent = readFileSync(envPath, 'utf8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
} catch { /* .env file is optional */ }

const COPILOT_TOKEN_URL = 'https://api.github.com/copilot_internal/v2/token';
const COPILOT_EDITOR_VERSION = 'vscode/1.95.0';
const COPILOT_INTEGRATION_ID = 'vscode-chat';
const COPILOT_TOKEN_PLACEHOLDER = 'REPLACE_WITH_YOUR_GITHUB_PAT';
const PING_MESSAGES = [{ role: 'user', content: 'ping' }];
const TEST_TIMEOUT_MS = 30000;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms)),
  ]);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Retries on HTTP 429 (rate limit) and transient timeouts with backoff. */
async function withRateLimitRetry(fn, { retries = 3, baseDelayMs = 2000 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const isTransient = /HTTP 429/.test(err.message) || /timed out/.test(err.message);
      if (!isTransient || attempt === retries) throw err;
      const delay = baseDelayMs * 2 ** attempt;
      console.log(`    (transient error "${err.message}", retrying in ${delay}ms...)`);
      await sleep(delay);
    }
  }
  throw lastErr;
}

async function testOpenAiModel(provider, modelId) {
  const resp = await withTimeout(
    fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({ model: modelId, messages: PING_MESSAGES, max_tokens: 16 }),
    }),
    TEST_TIMEOUT_MS
  );
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`HTTP ${resp.status}: ${text.slice(0, 300)}`);
  }
  const data = await resp.json();
  if (!Array.isArray(data.choices) || data.choices.length === 0) {
    throw new Error('Response had no choices');
  }
}

async function exchangeCopilotToken(provider) {
  const resp = await withTimeout(
    fetch(COPILOT_TOKEN_URL, {
      headers: {
        Authorization: `token ${provider.token}`,
        Accept: 'application/json',
        'User-Agent': 'GithubCopilotChat/0.26.7',
        'Editor-Version': COPILOT_EDITOR_VERSION,
      },
    }),
    TEST_TIMEOUT_MS
  );
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`token exchange failed: HTTP ${resp.status}: ${text.slice(0, 300)}`);
  }
  const data = await resp.json();
  return {
    bearer: data.token,
    apiBase: data.endpoints?.api || 'https://api.githubcopilot.com',
  };
}

async function discoverCopilotModels(session) {
  const resp = await withTimeout(
    fetch(`${session.apiBase}/models`, {
      headers: {
        Authorization: `Bearer ${session.bearer}`,
        'Editor-Version': COPILOT_EDITOR_VERSION,
        'Copilot-Integration-Id': COPILOT_INTEGRATION_ID,
      },
    }),
    TEST_TIMEOUT_MS
  );
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`model discovery failed: HTTP ${resp.status}: ${text.slice(0, 300)}`);
  }
  const data = await resp.json();
  const list = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
  return list.map((m) => m.id).filter(Boolean);
}

async function testCopilotModel(session, modelId) {
  const resp = await withTimeout(
    fetch(`${session.apiBase}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.bearer}`,
        'Editor-Version': COPILOT_EDITOR_VERSION,
        'Copilot-Integration-Id': COPILOT_INTEGRATION_ID,
      },
      body: JSON.stringify({ model: modelId, messages: PING_MESSAGES, max_tokens: 16 }),
    }),
    TEST_TIMEOUT_MS
  );
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`HTTP ${resp.status}: ${text.slice(0, 300)}`);
  }
  const data = await resp.json();
  if (!Array.isArray(data.choices) || data.choices.length === 0) {
    throw new Error('Response had no choices');
  }
}

async function runTests(sourceConfig) {
  /** @type {{id:string, provider:string, verified:boolean, lastTestedAt:string, lastError?:string}[]} */
  const results = [];
  const verifiedProviderNames = new Set();

  for (const provider of sourceConfig.providers) {
    if (provider.type === 'copilot') {
      if (!provider.token || provider.token === COPILOT_TOKEN_PLACEHOLDER) {
        console.log(`\n[${provider.name}] skipped — no GitHub token configured (fill in "token" in llmConfig.json)`);
        continue;
      }

      console.log(`\n[${provider.name}] exchanging GitHub Copilot token...`);
      let session;
      try {
        session = await exchangeCopilotToken(provider);
      } catch (err) {
        console.log(`[${provider.name}] ❌ token exchange failed: ${err.message}`);
        continue;
      }

      console.log(`[${provider.name}] discovering available models...`);
      let modelIds;
      try {
        modelIds = await discoverCopilotModels(session);
      } catch (err) {
        console.log(`[${provider.name}] ❌ model discovery failed: ${err.message}`);
        continue;
      }
      if (modelIds.length === 0) {
        console.log(`[${provider.name}] no models returned by Copilot /models endpoint`);
        continue;
      }

      for (const modelId of modelIds) {
        const lastTestedAt = new Date().toISOString();
        try {
          await withRateLimitRetry(() => testCopilotModel(session, modelId));
          console.log(`[${provider.name}] ✅ ${modelId}`);
          results.push({ id: modelId, provider: provider.name, verified: true, lastTestedAt });
          verifiedProviderNames.add(provider.name);
        } catch (err) {
          console.log(`[${provider.name}] ❌ ${modelId}: ${err.message}`);
          results.push({ id: modelId, provider: provider.name, verified: false, lastTestedAt, lastError: err.message });
        }
        await sleep(1000); // stagger requests to reduce rate-limit pressure
      }
      continue;
    }

    // openai-compatible provider: test every model explicitly assigned to it
    const models = sourceConfig.models.filter((m) => m.provider === provider.name);
    if (models.length === 0) continue;
    console.log(`\n[${provider.name}] testing ${models.length} model(s)...`);
    for (const model of models) {
      const lastTestedAt = new Date().toISOString();
      try {
        await withRateLimitRetry(() => testOpenAiModel(provider, model.id));
        console.log(`[${provider.name}] ✅ ${model.id}`);
        results.push({ id: model.id, provider: provider.name, verified: true, lastTestedAt });
        verifiedProviderNames.add(provider.name);
      } catch (err) {
        console.log(`[${provider.name}] ❌ ${model.id}: ${err.message}`);
        results.push({ id: model.id, provider: provider.name, verified: false, lastTestedAt, lastError: err.message });
      }
      await sleep(1000); // stagger requests to reduce rate-limit pressure
    }
  }

  return { results, verifiedProviderNames };
}

function buildModelConfigJson(sourceConfig, results, verifiedProviderNames) {
  const verifiedModels = results.filter((r) => r.verified);
  const providers = sourceConfig.providers.filter((p) => verifiedProviderNames.has(p.name));
  return maskSecretsForOutput({
    providers,
    models: verifiedModels,
  });
}

function findPrecedingCommentStart(lines, keyIdx) {
  let start = keyIdx;
  while (start > 0 && /^\s*#/.test(lines[start - 1])) start--;
  return start;
}

function spliceLlmBlockIntoYaml(existingYaml, llmYamlBlock) {
  const lines = existingYaml.split('\n');
  const llmLineIdx = lines.findIndex((l) => /^llm:\s*$/.test(l));
  if (llmLineIdx === -1) {
    // No existing llm: block — prepend one.
    return `${llmYamlBlock}\n\n${existingYaml}`;
  }

  let nextKeyIdx = lines.length;
  for (let i = llmLineIdx + 1; i < lines.length; i++) {
    if (/^[A-Za-z_][\w-]*:/.test(lines[i])) {
      nextKeyIdx = i;
      break;
    }
  }

  const blockStart = findPrecedingCommentStart(lines, llmLineIdx);
  const blockEnd = findPrecedingCommentStart(lines, nextKeyIdx);

  const before = lines.slice(0, blockStart).join('\n').replace(/\s+$/, '');
  const after = lines.slice(blockEnd).join('\n');
  return [before, llmYamlBlock, after].filter((s) => s.length > 0).join('\n\n');
}

/**
 * Replace real secrets in output configs with environment variable placeholders
 * so they are safe to commit. The runtime (configService.ts) resolves them from
 * import.meta.env (VITE_ prefix) at startup.
 */
function maskSecretsForOutput(config) {
  return JSON.parse(
    JSON.stringify(config, (key, value) => {
      if (key === 'apiKey' && typeof value === 'string' && value.length > 20) {
        return '${AZURE_API_KEY}';
      }
      if (key === 'token' && typeof value === 'string' && value.length > 20) {
        return '${GITHUB_PAT}';
      }
      return value;
    })
  );
}

function buildLlmYamlBlock(modelConfig) {
  const safe = maskSecretsForOutput(modelConfig);
  const lines = [
    '# ========== LLM Configuration ==========',
    '# Auto-generated by scripts/sync-llm-config.mjs — do not edit models by hand here.',
    '# Edit llmConfig.json (repo root) instead, then re-run `npm run sync-llm`.',
    '# Only models that passed the minimal connectivity test are listed below.',
    'llm:',
    '  providers:',
  ];
  for (const p of safe.providers) {
    lines.push(`    - name: ${p.name}`);
    lines.push(`      type: ${p.type}`);
    if (p.label) lines.push(`      label: ${JSON.stringify(p.label)}`);
    if (p.baseUrl) lines.push(`      baseUrl: ${p.baseUrl}`);
    if (p.apiKey) lines.push(`      apiKey: ${p.apiKey}`);
    if (p.token) lines.push(`      token: ${p.token}`);
  }
  lines.push('');
  lines.push('  models:');
  for (const m of modelConfig.models) {
    lines.push(`    - id: ${m.id}`);
    lines.push(`      provider: ${m.provider}`);
    lines.push(`      verified: true`);
    lines.push(`      lastTestedAt: ${m.lastTestedAt}`);
  }
  return lines.join('\n');
}

function writeJson(filePath, data) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n');
}

function updateAgentConfigYaml(filePath, llmYamlBlock) {
  const existing = readFileSync(filePath, 'utf8');
  const updated = spliceLlmBlockIntoYaml(existing, llmYamlBlock);
  writeFileSync(filePath, updated);
}

/**
 * Resolve environment variable placeholders in config values.
 * Supports ${ENV_VAR} and $ENV_VAR syntax. If the env var is not set,
 * the placeholder is left as-is (so the error message is clear).
 */
function resolveEnvVars(obj) {
  if (typeof obj === 'string') {
    return obj.replace(/\$\{(\w+)\}/g, (_, name) => process.env[name] ?? `\${${name}}`);
  }
  if (Array.isArray(obj)) {
    return obj.map(resolveEnvVars);
  }
  if (obj && typeof obj === 'object') {
    const resolved = {};
    for (const [key, value] of Object.entries(obj)) {
      resolved[key] = resolveEnvVars(value);
    }
    return resolved;
  }
  return obj;
}

async function main() {
  const rawConfig = JSON.parse(readFileSync(SOURCE_CONFIG_PATH, 'utf8'));
  const sourceConfig = resolveEnvVars(rawConfig);

  console.log(`Syncing LLM config from ${SOURCE_CONFIG_PATH}`);
  const { results, verifiedProviderNames } = await runTests(sourceConfig);

  const modelConfig = buildModelConfigJson(sourceConfig, results, verifiedProviderNames);
  const llmYamlBlock = buildLlmYamlBlock(modelConfig);

  // Runtime copies (served by Vite from public/) — these are what the app reads.
  writeJson(path.join(APP_ROOT, 'public/config/model-config.json'), modelConfig);
  updateAgentConfigYaml(path.join(APP_ROOT, 'public/agent-config.yml'), llmYamlBlock);

  // Source-tree mirrors (kept identical to avoid drift between config/ and public/).
  writeJson(path.join(APP_ROOT, 'config/model-config.json'), modelConfig);
  updateAgentConfigYaml(path.join(APP_ROOT, 'config/agent-config.yml'), llmYamlBlock);

  const reportPath = path.join(APP_ROOT, 'runtime/sync-llm-report.json');
  writeJson(reportPath, { syncedAt: new Date().toISOString(), results });

  const passed = results.filter((r) => r.verified).length;
  const failed = results.length - passed;
  console.log(`\n--- Sync summary ---`);
  console.log(`${passed} model(s) verified and synced, ${failed} failed and were excluded.`);
  console.log(`Full report: ${reportPath}`);

  if (failed > 0) {
    console.log('\nFailed models:');
    for (const r of results.filter((r) => !r.verified)) {
      console.log(`  - [${r.provider}] ${r.id}: ${r.lastError}`);
    }
  }
}

main().catch((err) => {
  console.error('sync-llm-config failed:', err);
  process.exit(1);
});
