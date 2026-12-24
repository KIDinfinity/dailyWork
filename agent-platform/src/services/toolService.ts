/**
 * Tool Execution Service
 *
 * Executes tool invocations (e.g. /jira-fetch NBID-4013) by calling the
 * appropriate backend API. Each tool maps to a real API call using credentials
 * from agent-config.yml.
 */
import { loadAppConfig } from './configService';
import mammoth from 'mammoth';

// ---------------------------------------------------------------------------
// Tool execution result
// ---------------------------------------------------------------------------

export interface ToolExecutionResult {
  toolId: string;
  success: boolean;
  /** Human-readable summary of what happened, for the LLM to consume. */
  summary: string;
  /** Raw output data, if applicable. */
  data?: unknown;
  /** Error message if success is false. */
  error?: string;
}

// ---------------------------------------------------------------------------
// Tool argument parsing
// ---------------------------------------------------------------------------

/**
 * Parse a `/toolId args...` pattern from a prompt.
 * Returns an array of { toolId, argsString } for each tool invocation found.
 */
export function parseToolInvocations(prompt: string): Array<{ toolId: string; args: string }> {
  const results: Array<{ toolId: string; args: string }> = [];
  // Match /toolId followed by optional arguments until end of line or next /
  const regex = /\/([a-z][a-z0-9-]*)\s+([^/]*?)(?=\s*\/[a-z]|\s*$)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(prompt)) !== null) {
    const toolId = match[1];
    const args = match[2].trim();
    results.push({ toolId, args });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Jira API helpers
// ---------------------------------------------------------------------------

interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
}

async function getJiraConfig(): Promise<JiraConfig> {
  const appConfig = await loadAppConfig();
  const jira = appConfig.jira;
  if (!jira.baseUrl || jira.baseUrl === 'https://your-domain.atlassian.net') {
    throw new Error(
      'Jira base URL is not configured. Please set jira.baseUrl in config/agent-config.yml to your actual Jira instance URL (e.g. https://your-company.atlassian.net).'
    );
  }
  if (!jira.email || jira.email === 'your-email@example.com') {
    throw new Error(
      'Jira email is not configured. Please set jira.email in config/agent-config.yml to your Atlassian account email.'
    );
  }
  if (!jira.apiToken || jira.apiToken === 'your-jira-token-here') {
    throw new Error(
      'Jira API token is not configured. Please set jira.apiToken in config/agent-config.yml. Generate one at https://id.atlassian.com/manage-profile/security/api-tokens.'
    );
  }
  return jira;
}

function makeBasicAuth(email: string, token: string): string {
  return 'Basic ' + btoa(`${email}:${token}`);
}

/**
 * Build the Jira API URL. In development, we proxy through Vite's dev server
 * to avoid CORS issues (Jira's REST API blocks browser-origin requests).
 * In production, the API would need a backend proxy.
 */
function buildJiraUrl(path: string): string {
  // Use the Vite dev proxy in development
  if (import.meta.env.DEV) {
    return `/api/jira${path}`;
  }
  // In production, this would need a real backend proxy
  // For now, fall back to direct call (will likely fail due to CORS)
  return path;
}

// ---------------------------------------------------------------------------
// ADF (Atlassian Document Format) → Markdown converter
// ---------------------------------------------------------------------------

/**
 * Convert a Jira ADF document node to Markdown text.
 * Handles: paragraph, text (with marks), heading, bulletList, orderedList,
 * listItem, codeBlock, blockquote, rule, mediaGroup/media, inlineCard, mention.
 */
function adfToMarkdown(node: any): string {
  if (!node) return '';

  switch (node.type) {
    case 'doc':
      return (node.content || []).map(adfToMarkdown).join('\n\n');

    case 'paragraph':
      return (node.content || []).map(adfToMarkdown).join('');

    case 'text': {
      let text = node.text || '';
      // Apply marks (strong, em, code, link, etc.)
      for (const mark of node.marks || []) {
        switch (mark.type) {
          case 'strong': text = `**${text}**`; break;
          case 'em': text = `*${text}*`; break;
          case 'code': text = `\`${text}\``; break;
          case 'strike': text = `~~${text}~~`; break;
          case 'underline': text = `<u>${text}</u>`; break;
          case 'link': text = `[${text}](${mark.attrs?.href || '#'})`; break;
          case 'textColor': text = `<span style="color:${mark.attrs?.color || 'inherit'}">${text}</span>`; break;
        }
      }
      return text;
    }

    case 'heading':
      return `${'#'.repeat(node.attrs?.level || 1)} ${(node.content || []).map(adfToMarkdown).join('')}`;

    case 'bulletList':
      return (node.content || []).map(adfToMarkdown).join('\n');

    case 'orderedList':
      return (node.content || []).map((item: any, i: number) => {
        const inner = adfToMarkdown(item).replace(/^\s*/, '');
        return `${i + 1}. ${inner}`;
      }).join('\n');

    case 'listItem':
      return `- ${(node.content || []).map(adfToMarkdown).join('')}`;

    case 'codeBlock':
      return `\`\`\`${node.attrs?.language || ''}\n${(node.content || []).map(adfToMarkdown).join('')}\n\`\`\``;

    case 'blockquote':
      return `> ${(node.content || []).map(adfToMarkdown).join('\n> ')}`;

    case 'rule':
      return '---';

    case 'mention':
      return `@${node.attrs?.text || node.attrs?.id || 'unknown'}`;

    case 'inlineCard':
    case 'blockCard': {
      const url = node.attrs?.url || '';
      return url ? `[${url}](${url})` : '';
    }

    case 'mediaGroup':
      return (node.content || []).map(adfToMarkdown).join('\n');

    case 'media': {
      const mediaUrl = node.attrs?.url || node.attrs?.id || '';
      const alt = node.attrs?.alt || 'image';
      if (mediaUrl) return `![${alt}](${mediaUrl})`;
      return '';
    }

    case 'table': {
      const rows = (node.content || []).map(adfToMarkdown);
      return rows.join('\n');
    }

    case 'tableRow':
      return `| ${(node.content || []).map(adfToMarkdown).join(' | ')} |`;

    case 'tableHeader':
      return `| ${(node.content || []).map(adfToMarkdown).join(' | ')} |`;

    case 'tableCell': {
      const inner = (node.content || []).map(adfToMarkdown).join('');
      return inner;
    }

    case 'emoji':
      return node.attrs?.shortName || node.attrs?.text || '';

    case 'hardBreak':
      return '\n';

    default:
      // Unknown node types: try to render their content
      if (node.content) return (node.content || []).map(adfToMarkdown).join('');
      return '';
  }
}

// ---------------------------------------------------------------------------
// Tool: jira-fetch
// ---------------------------------------------------------------------------

async function executeJiraFetch(args: string): Promise<ToolExecutionResult> {
  const ticketKey = args.trim();
  if (!ticketKey) {
    return {
      toolId: 'jira-fetch',
      success: false,
      error: 'Missing ticket key. Usage: /jira-fetch NBID-4013',
      summary: 'Failed: no ticket key provided.',
    };
  }

  try {
    const jira = await getJiraConfig();
    const auth = makeBasicAuth(jira.email, jira.apiToken);

    // Use '*all' to include all system and custom fields (e.g. Acceptance Criteria stored in customfield_*)
    const fields = '*all';

    const apiPath = `/rest/api/3/issue/${encodeURIComponent(ticketKey)}?fields=${fields}`;
    const url = buildJiraUrl(apiPath);
    const resp = await fetch(url, {
      headers: {
        Authorization: auth,
        Accept: 'application/json',
      },
    });

    if (!resp.ok) {
      const text = await resp.text();
      let detail = text;
      try {
        const errJson = JSON.parse(text);
        detail = errJson.errorMessages?.join('; ') || errJson.message || text;
      } catch { /* not JSON */ }
      return {
        toolId: 'jira-fetch',
        success: false,
        error: `Jira API returned ${resp.status}: ${detail}`,
        summary: `Failed to fetch ${ticketKey}: HTTP ${resp.status} — ${detail}`,
      };
    }

    const data = await resp.json();
    const fields_data = data.fields || {};

    // Convert ADF description to Markdown
    const descriptionMd = fields_data.description
      ? adfToMarkdown(fields_data.description)
      : 'No description';

    // Fetch attachments: images as base64, documents (.docx/.txt/.pdf) as extracted text.
    // Jira's attachment content/thumbnail APIs return 303 redirects to
    // api.media.atlassian.com. We use redirect: 'manual' to capture the
    // Location header, rewrite it to go through our /api/jira-media proxy,
    // then fetch the actual bytes.
    const attachments = fields_data.attachment || [];
    const imageAttachments: string[] = [];
    const nonImageAttachments: string[] = [];
    const documentContents: string[] = []; // extracted text from .docx/.txt/.pdf
    const MAX_IMAGES = 5;
    const MAX_IMAGE_SIZE = 2 * 1024 * 1024; // 2 MB
    const MAX_DOC_SIZE = 5 * 1024 * 1024; // 5 MB for documents
    const MAX_DOCS = 3; // max documents to extract text from

    // Helper: download attachment content via Jira API (handles redirect to media CDN)
    async function downloadAttachment(attId: string, isThumbnail: boolean): Promise<Blob | null> {
      const contentPath = isThumbnail
        ? `/rest/api/3/attachment/thumbnail/${encodeURIComponent(attId)}`
        : `/rest/api/3/attachment/content/${encodeURIComponent(attId)}`;
      const contentUrl = buildJiraUrl(contentPath);

      const redirectResp = await fetch(contentUrl, {
        headers: { Authorization: auth },
        redirect: 'manual',
      });

      if (redirectResp.status >= 300 && redirectResp.status < 400) {
        const location = redirectResp.headers.get('Location');
        if (location) {
          let proxiedUrl = location;
          try {
            const locUrl = new URL(location);
            if (locUrl.hostname === 'api.media.atlassian.com') {
              proxiedUrl = `/api/jira-media${locUrl.pathname}${locUrl.search}`;
            }
          } catch { /* keep original */ }
          const resp = await fetch(proxiedUrl);
          if (resp.ok) return await resp.blob();
        }
      } else if (redirectResp.ok) {
        return await redirectResp.blob();
      }
      return null;
    }

    // Helper: extract text from a document blob
    async function extractDocumentText(blob: Blob, filename: string, mimeType: string): Promise<string | null> {
      const ext = filename.toLowerCase().split('.').pop() || '';
      try {
        if (ext === 'docx' || mimeType.includes('officedocument.wordprocessingml') || mimeType.includes('vnd.openxmlformats')) {
          const arrayBuffer = await blob.arrayBuffer();
          const result = await mammoth.extractRawText({ arrayBuffer });
          return result.value.trim() || null;
        } else if (ext === 'txt' || mimeType.startsWith('text/')) {
          return await blob.text();
        } else if (ext === 'csv') {
          return await blob.text();
        }
        // For other types (.pdf, .xlsx, etc.), we can't easily extract text in browser
        // Return null to indicate unsupported format
        return null;
      } catch {
        return null;
      }
    }

    for (const att of attachments) {
      const isImage = (att.mimeType || '').startsWith('image/');
      const ext = (att.filename || '').toLowerCase().split('.').pop() || '';
      const isDocument = ['docx', 'doc', 'txt', 'csv', 'pdf'].includes(ext);

      if (isImage && imageAttachments.length < MAX_IMAGES && att.size <= MAX_IMAGE_SIZE) {
        try {
          const imageBlob = await downloadAttachment(att.id, true);
          if (imageBlob) {
            const base64 = await blobToBase64(imageBlob);
            imageAttachments.push(
              `![${att.filename}](${base64} "${att.filename} (${(att.size / 1024).toFixed(1)} KB)")`
            );
          } else {
            nonImageAttachments.push(`- ${att.filename} (${(att.size / 1024).toFixed(1)} KB) [download failed]`);
          }
        } catch {
          nonImageAttachments.push(`- ${att.filename} (${(att.size / 1024).toFixed(1)} KB) [download error]`);
        }
      } else if (isDocument && documentContents.length < MAX_DOCS && att.size <= MAX_DOC_SIZE) {
        // Download and extract text from document attachments
        try {
          const docBlob = await downloadAttachment(att.id, false);
          if (docBlob) {
            const text = await extractDocumentText(docBlob, att.filename, att.mimeType || '');
            if (text) {
              documentContents.push(`### 📄 ${att.filename}\n\n${text}`);
            } else {
              nonImageAttachments.push(`- ${att.filename} (${(att.size / 1024).toFixed(1)} KB) [unsupported format or extraction failed]`);
            }
          } else {
            nonImageAttachments.push(`- ${att.filename} (${(att.size / 1024).toFixed(1)} KB) [download failed]`);
          }
        } catch {
          nonImageAttachments.push(`- ${att.filename} (${(att.size / 1024).toFixed(1)} KB) [download error]`);
        }
      } else if (isImage) {
        nonImageAttachments.push(`- ${att.filename} (${(att.size / 1024).toFixed(1)} KB) [skipped: too large or limit reached]`);
      } else if (isDocument) {
        nonImageAttachments.push(`- ${att.filename} (${(att.size / 1024).toFixed(1)} KB) [skipped: too large or limit reached]`);
      } else {
        nonImageAttachments.push(`- ${att.filename} (${(att.size / 1024).toFixed(1)} KB)`);
      }
    }

    let summary = [
      `## Jira Ticket: [${data.key}](${jira.baseUrl}/browse/${data.key})`,
      '',
      `| Field | Value |`,
      `|-------|-------|`,
      `| **Summary** | ${fields_data.summary || 'N/A'} |`,
      `| **Status** | ${fields_data.status?.name || 'N/A'} |`,
      `| **Type** | ${fields_data.issuetype?.name || 'N/A'} |`,
      `| **Priority** | ${fields_data.priority?.name || 'N/A'} |`,
      `| **Assignee** | ${fields_data.assignee?.displayName || 'Unassigned'} |`,
      `| **Reporter** | ${fields_data.reporter?.displayName || 'N/A'} |`,
      `| **Labels** | ${(fields_data.labels || []).join(', ') || 'None'} |`,
      `| **Components** | ${(fields_data.components || []).map((c: any) => c.name).join(', ') || 'None'} |`,
      `| **Created** | ${fields_data.created || 'N/A'} |`,
      `| **Updated** | ${fields_data.updated || 'N/A'} |`,
      '',
      '---',
      '',
      '### Description',
      '',
      descriptionMd,
      '',
    ].join('\n');

    // Add custom fields (e.g. Acceptance Criteria, Story Points, etc.)
    // Jira stores AC and other custom fields in customfield_* keys.
    // We need to map customfield IDs to human-readable names.
    // First, try to fetch field metadata to get name mappings.
    let fieldNameMap: Record<string, string> = {};
    try {
      const fieldMetaPath = '/rest/api/3/field';
      const fieldMetaUrl = buildJiraUrl(fieldMetaPath);
      const fieldMetaResp = await fetch(fieldMetaUrl, {
        headers: { Authorization: auth, Accept: 'application/json' },
      });
      if (fieldMetaResp.ok) {
        const fieldMetaData = await fieldMetaResp.json();
        for (const f of (fieldMetaData as any[])) {
          if (f.id && f.name) {
            fieldNameMap[f.id] = f.name;
          }
        }
      }
    } catch { /* field metadata fetch is best-effort; proceed without it */ }

    const customFieldSections: string[] = [];
    for (const [key, value] of Object.entries(fields_data)) {
      if (key.startsWith('customfield_') && value != null) {
        const fieldName = fieldNameMap[key] || key;

        let displayValue = '';
        if (value === null || value === undefined) {
          continue;
        } else if (typeof value === 'string') {
          displayValue = value;
        } else if (typeof value === 'number' || typeof value === 'boolean') {
          displayValue = String(value);
        } else if (Array.isArray(value)) {
          if (value.length === 0) continue;
          displayValue = value.map((v: any) => {
            if (typeof v === 'string') return v;
            return v.name || v.value || v.displayName || v.key || JSON.stringify(v);
          }).join(', ');
        } else if (typeof value === 'object') {
          // Check for ADF (Atlassian Document Format) — rich text fields like AC
          if ((value as any).type === 'doc' && Array.isArray((value as any).content)) {
            displayValue = adfToMarkdown(value);
          } else if ((value as any).value) {
            displayValue = String((value as any).value);
          } else if ((value as any).name) {
            displayValue = (value as any).name;
          } else if ((value as any).displayName) {
            displayValue = (value as any).displayName;
          } else if ((value as any).key) {
            displayValue = (value as any).key;
          } else {
            // Skip empty objects
            if (Object.keys(value as object).length === 0) continue;
            displayValue = JSON.stringify(value);
          }
        }

        if (displayValue && displayValue.trim()) {
          customFieldSections.push(`**${fieldName}**: ${displayValue}`);
        }
      }
    }
    if (customFieldSections.length > 0) {
      summary += '\n---\n\n### Custom Fields\n\n';
      summary += customFieldSections.join('\n\n') + '\n';
    }

    // Add comments
    const comments = fields_data.comment?.comments || [];
    if (comments.length > 0) {
      summary += '\n---\n\n### Comments\n\n';
      for (const c of comments) {
        const commentBody = c.body
          ? (typeof c.body === 'object' ? adfToMarkdown(c.body) : c.body)
          : '';
        summary += `> **${c.author?.displayName || 'Unknown'}** — *${c.created}*\n>\n> ${commentBody.replace(/\n/g, '\n> ')}\n\n`;
      }
    }

    // Add document contents (extracted text from .docx/.txt/.csv)
    if (documentContents.length > 0) {
      summary += '\n---\n\n### Attached Document Contents\n\n';
      summary += documentContents.join('\n\n---\n\n') + '\n';
    }

    // Add images
    if (imageAttachments.length > 0) {
      summary += '\n---\n\n### Attached Images\n\n';
      summary += imageAttachments.join('\n\n') + '\n';
    }

    // Add other attachments
    if (nonImageAttachments.length > 0) {
      summary += '\n### Other Attachments\n\n';
      summary += nonImageAttachments.join('\n') + '\n';
    }

    return {
      toolId: 'jira-fetch',
      success: true,
      summary,
      data,
    };
  } catch (err: any) {
    let errorDetail = err.message || 'Unknown error';
    if (errorDetail === 'Failed to fetch' || errorDetail.includes('NetworkError')) {
      errorDetail = 'Network error: unable to reach Jira API. This may be due to CORS restrictions (browser blocking the request) or the Jira instance being unreachable. Check that jira.baseUrl is correct and that the Vite dev proxy is running.';
    }
    return {
      toolId: 'jira-fetch',
      success: false,
      error: errorDetail,
      summary: `Failed to fetch ${ticketKey}: ${errorDetail}`,
    };
  }
}

/** Convert a Blob to a base64 data URI string. */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// ---------------------------------------------------------------------------
// Tool: jira-comment
// ---------------------------------------------------------------------------

async function executeJiraComment(args: string): Promise<ToolExecutionResult> {
  // Parse args: first token is ticketKey, rest is comment text
  const parts = args.split(/\s+/);
  const ticketKey = parts[0];
  const commentText = parts.slice(1).join(' ');

  if (!ticketKey) {
    return {
      toolId: 'jira-comment',
      success: false,
      error: 'Missing ticket key. Usage: /jira-comment NBID-4013 Your comment here',
      summary: 'Failed: no ticket key provided.',
    };
  }

  if (!commentText) {
    return {
      toolId: 'jira-comment',
      success: false,
      error: 'Missing comment text. Usage: /jira-comment NBID-4013 Your comment here',
      summary: 'Failed: no comment text provided.',
    };
  }

  try {
    const jira = await getJiraConfig();
    const auth = makeBasicAuth(jira.email, jira.apiToken);

    const apiPath = `/rest/api/3/issue/${encodeURIComponent(ticketKey)}/comment`;
    const url = buildJiraUrl(apiPath);
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: auth,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        body: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: commentText,
                },
              ],
            },
          ],
        },
      }),
    });

    if (!resp.ok) {
      const text = await resp.text();
      let detail = text;
      try {
        const errJson = JSON.parse(text);
        detail = errJson.errorMessages?.join('; ') || errJson.message || text;
      } catch { /* not JSON */ }
      return {
        toolId: 'jira-comment',
        success: false,
        error: `Jira API returned ${resp.status}: ${detail}`,
        summary: `Failed to comment on ${ticketKey}: HTTP ${resp.status} — ${detail}`,
      };
    }

    const data = await resp.json();
    return {
      toolId: 'jira-comment',
      success: true,
      summary: `✅ Comment posted to ${ticketKey} (comment ID: ${data.id}).\nComment: "${commentText.slice(0, 200)}${commentText.length > 200 ? '...' : ''}"`,
      data,
    };
  } catch (err: any) {
    let errorDetail = err.message || 'Unknown error';
    if (errorDetail === 'Failed to fetch' || errorDetail.includes('NetworkError')) {
      errorDetail = 'Network error: unable to reach Jira API. This may be due to CORS restrictions or the Jira instance being unreachable. Check that jira.baseUrl is correct and that the Vite dev proxy is running.';
    }
    return {
      toolId: 'jira-comment',
      success: false,
      error: errorDetail,
      summary: `Failed to comment on ${ticketKey}: ${errorDetail}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Tool: email_agent tools (git/fs/doc operations executed server-side)
// ---------------------------------------------------------------------------

/** Tool ids backed by the generic `/api/email-agent/tool` Node endpoint (see vite.config.ts + server/tools.mjs). */
const EMAIL_AGENT_TOOL_IDS = [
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
  'git-multi-repo-status',
] as const;

/**
 * Execute an email_agent tool. `args` is a JSON string of the tool's input
 * object, e.g. `/path-resolver {"region":"VN","templateCode":"T1","pathKey":"emailRootPath"}`.
 */
async function executeEmailAgentTool(toolId: string, args: string): Promise<ToolExecutionResult> {
  let input: Record<string, unknown> = {};
  if (args.trim()) {
    try {
      input = JSON.parse(args);
    } catch {
      return {
        toolId,
        success: false,
        error: 'Invalid JSON input.',
        summary: `Failed: /${toolId} expects a JSON object as its argument, e.g. /${toolId} {"key":"value"}`,
      };
    }
  }

  try {
    const resp = await fetch('/api/email-agent/tool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId, input }),
    });
    const result = await resp.json();
    if (!result.success) {
      return {
        toolId,
        success: false,
        error: result.error,
        summary: `Failed: ${result.error}`,
      };
    }
    return {
      toolId,
      success: true,
      summary: `✅ /${toolId} succeeded.\n\`\`\`json\n${JSON.stringify(result.data, null, 2)}\n\`\`\``,
      data: result.data,
    };
  } catch (err: any) {
    const errorDetail = err?.message || 'Unknown error';
    return {
      toolId,
      success: false,
      error: errorDetail,
      summary: `Failed to call /${toolId}: ${errorDetail}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Tool: normal-agent tools (i18n git/fs/liquibase operations executed server-side)
// ---------------------------------------------------------------------------

/** Tool ids backed by the generic `/api/normal-agent/tool` Node endpoint (see vite.config.ts + server/tools.mjs). */
const NORMAL_AGENT_TOOL_IDS = [
  'git-sync-branch-venus',
  'excel-prepare',
  'liquibase-upload',
  'liquibase-generate',
  'git-commit-push-venus',
  'branch-checkout',
  'db-query-template-config',
  'liquibase-email-template-update',
  'git-commit-push-mc',
] as const;

/**
 * Execute a normal-agent tool. `args` is a JSON string of the tool's input
 * object, e.g. `/git-sync-branch-venus {"branchType":"feature","jiraNo":"VENUS-18477","msg":"fullNameConfig"}`.
 */
async function executeNormalAgentTool(toolId: string, args: string): Promise<ToolExecutionResult> {
  let input: Record<string, unknown> = {};
  if (args.trim()) {
    try {
      input = JSON.parse(args);
    } catch {
      return {
        toolId,
        success: false,
        error: 'Invalid JSON input.',
        summary: `Failed: /${toolId} expects a JSON object as its argument, e.g. /${toolId} {"key":"value"}`,
      };
    }
  }

  try {
    const resp = await fetch('/api/normal-agent/tool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId, input }),
    });
    const result = await resp.json();
    if (!result.success) {
      return {
        toolId,
        success: false,
        error: result.error,
        summary: `Failed: ${result.error}`,
      };
    }
    return {
      toolId,
      success: true,
      summary: `✅ /${toolId} succeeded.\n\`\`\`json\n${JSON.stringify(result.data, null, 2)}\n\`\`\``,
      data: result.data,
    };
  } catch (err: any) {
    const errorDetail = err?.message || 'Unknown error';
    return {
      toolId,
      success: false,
      error: errorDetail,
      summary: `Failed to call /${toolId}: ${errorDetail}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Tool dispatcher
// ---------------------------------------------------------------------------

const TOOL_EXECUTORS: Record<string, (args: string) => Promise<ToolExecutionResult>> = {
  'jira-fetch': executeJiraFetch,
  'jira-comment': executeJiraComment,
  ...Object.fromEntries(
    EMAIL_AGENT_TOOL_IDS.map((toolId) => [toolId, (args: string) => executeEmailAgentTool(toolId, args)])
  ),
  ...Object.fromEntries(
    NORMAL_AGENT_TOOL_IDS.map((toolId) => [toolId, (args: string) => executeNormalAgentTool(toolId, args)])
  ),
};

/**
 * Execute a single tool invocation.
 */
export async function executeTool(toolId: string, args: string): Promise<ToolExecutionResult> {
  const executor = TOOL_EXECUTORS[toolId];
  if (!executor) {
    return {
      toolId,
      success: false,
      error: `Unknown tool: ${toolId}`,
      summary: `Tool "${toolId}" is not recognized. Available tools: ${Object.keys(TOOL_EXECUTORS).join(', ')}`,
    };
  }
  return executor(args);
}

/**
 * Execute all tool invocations found in a prompt.
 * Returns the prompt with tool results appended, and the list of results.
 */
export async function executeToolsInPrompt(
  prompt: string
): Promise<{ augmentedPrompt: string; results: ToolExecutionResult[] }> {
  const invocations = parseToolInvocations(prompt);
  if (invocations.length === 0) {
    return { augmentedPrompt: prompt, results: [] };
  }

  const results: ToolExecutionResult[] = [];
  for (const inv of invocations) {
    const result = await executeTool(inv.toolId, inv.args);
    results.push(result);
  }

  // Build augmented prompt: original prompt + tool results
  const toolResultsSection = results
    .map(
      (r) =>
        `\n\n---\n## Tool Result: /${r.toolId}\n${r.success ? '✅ Success' : '❌ Failed'}\n${r.summary}`
    )
    .join('');

  return {
    augmentedPrompt: prompt + toolResultsSection,
    results,
  };
}
