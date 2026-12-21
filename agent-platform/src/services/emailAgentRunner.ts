/**
 * Real (non-simulated) runner for the email_agent's "preflight" steps — the
 * parts of email-workflow/attachment-workflow that are fully mechanical and
 * safe to automate: syncing the repo to a working branch, resolving the
 * target path, parsing the Word requirement, and checking whether the
 * target (and optional baseTemplate) file already exists.
 *
 * Deliberately stops short of writing/diffing real template content — that
 * step needs human review before touching a real production file, so the
 * UI surfaces the preflight results and lets a person decide what's next.
 */
import type { AgentInputField } from '../types';

export interface EmailAgentRunInput {
  type: 'email' | 'attachment';
  templateCode: string;
  region: string;
  jiraNo: string;
  wordPath: string;
  baseTemplate?: string;
  branch?: string;
  branchType?: string;
  shortMsg?: string;
}

export interface RunStepResult {
  step: string;
  toolId: string;
  success: boolean;
  summary: string;
  data?: unknown;
  error?: string;
}

/** Strip inline base64 data URIs (the main source of bloat in parsed Word docs) and cap length, for safe display. */
function previewText(text: string, maxLen = 2000): string {
  const stripped = text.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[inline image omitted]');
  return stripped.length > maxLen ? `${stripped.slice(0, maxLen)}… (truncated, ${stripped.length} chars total)` : stripped;
}

async function callTool(toolId: string, input: Record<string, unknown>): Promise<{ success: boolean; data?: any; error?: string }> {
  try {
    const resp = await fetch('/api/email-agent/tool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId, input }),
    });
    return await resp.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

/** camelCase-ish short branch-name fragment derived from a templateCode, e.g. "Conditional_Acceptance_Notice_Email_MHIT" -> "conditionalAcceptanceNoticeEmailMhit". */
export function deriveShortMsg(templateCode: string): string {
  const words = templateCode.split(/[_\-\s]+/).filter(Boolean);
  return words
    .map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
}

export async function runEmailAgentPreflight(
  input: EmailAgentRunInput,
  onStep?: (r: RunStepResult) => void
): Promise<RunStepResult[]> {
  const results: RunStepResult[] = [];
  const emit = (r: RunStepResult) => {
    results.push(r);
    onStep?.(r);
  };

  const branchType = input.branchType || 'feature';
  const shortMsg = input.shortMsg || deriveShortMsg(input.templateCode);

  // Step 1: repo-sync
  const syncRes = await callTool('git-sync-branch', {
    branchType,
    jiraNo: input.jiraNo,
    shortMsg,
    branch: input.branch || undefined,
  });
  emit({
    step: 'repo-sync',
    toolId: 'git-sync-branch',
    success: syncRes.success,
    summary: syncRes.success
      ? `当前分支：${syncRes.data.currentBranch}（${syncRes.data.reused ? '复用已存在分支，未动 master' : '已从 master 新建'}）`
      : `分支同步失败：${syncRes.error}`,
    data: syncRes.data,
    error: syncRes.error,
  });
  if (!syncRes.success) return results;

  // Step 2: resolve the target file path
  const pathKey = input.type === 'email' ? 'emailRootPath' : 'attachmentRootPath';
  const pathRes = await callTool('path-resolver', { region: input.region, templateCode: input.templateCode, pathKey });
  emit({
    step: 'requirement-intake (path)',
    toolId: 'path-resolver',
    success: pathRes.success,
    summary: pathRes.success ? `目标路径：${pathRes.data.resolvedPath}` : `路径解析失败：${pathRes.error}`,
    data: pathRes.data,
    error: pathRes.error,
  });
  if (!pathRes.success) return results;

  // Step 3: parse the requirement Word doc
  const wordRes = await callTool('word-parse', { wordPath: input.wordPath });
  emit({
    step: 'requirement-intake (word)',
    toolId: 'word-parse',
    success: wordRes.success,
    summary: wordRes.success
      ? `解析出 ${wordRes.data.sections.length} 个章节，共 ${wordRes.data.rawMarkdown.length} 字符${wordRes.data.warnings.length ? `，${wordRes.data.warnings.length} 条转换警告` : ''}。`
      : `Word 文档解析失败：${wordRes.error}`,
    data: wordRes.success
      ? {
          sections: wordRes.data.sections.map((s: { title: string; text: string }) => ({ title: s.title, text: previewText(s.text) })),
          warnings: wordRes.data.warnings,
        }
      : undefined,
    error: wordRes.error,
  });

  // Step 4: check whether the target file already exists
  const readRes = await callTool('fs-read-file', { path: pathRes.data.resolvedPath });
  emit({
    step: 'email-template-dev (exists check)',
    toolId: 'fs-read-file',
    success: readRes.success,
    summary: readRes.success
      ? readRes.data.exists
        ? `目标文件已存在（${readRes.data.content.length.toLocaleString()} 字符）— 需要 diff 现有内容，而不是新建。`
        : '目标文件不存在 — 将从 baseTemplate 复制或新建。'
      : `读取失败：${readRes.error}`,
    data: readRes.success ? { exists: readRes.data.exists, length: readRes.data.content?.length } : undefined,
    error: readRes.error,
  });

  // Step 5 (optional): if a baseTemplate was given and the target is new, also fetch the baseTemplate file for reference
  if (input.baseTemplate && readRes.success && !readRes.data.exists) {
    const basePathRes = await callTool('path-resolver', { region: input.region, templateCode: input.baseTemplate, pathKey });
    if (basePathRes.success) {
      const baseReadRes = await callTool('fs-read-file', { path: basePathRes.data.resolvedPath });
      emit({
        step: 'email-template-dev (baseTemplate)',
        toolId: 'fs-read-file',
        success: baseReadRes.success,
        summary: baseReadRes.success
          ? baseReadRes.data.exists
            ? `baseTemplate "${input.baseTemplate}" 已找到（${baseReadRes.data.content.length.toLocaleString()} 字符），可作为起点复制。`
            : `baseTemplate "${input.baseTemplate}" 在 ${basePathRes.data.resolvedPath} 未找到文件。`
          : `读取 baseTemplate 失败：${baseReadRes.error}`,
        data: baseReadRes.success ? { exists: baseReadRes.data.exists, length: baseReadRes.data.content?.length, path: basePathRes.data.resolvedPath } : undefined,
        error: baseReadRes.error,
      });
    }
  }

  return results;
}

/** Build antd Form initial values from an agent's inputFields defaults. */
export function defaultValuesFor(fields: AgentInputField[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const f of fields) if (f.default) values[f.name] = f.default;
  return values;
}
