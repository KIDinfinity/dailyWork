import type { CallTrace, CallTraceNode } from '../types';

function getDatePath(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}/${month}/${day}`;
}

function padSequence(seq: number): string {
  return String(seq).padStart(3, '0');
}

/**
 * Build a simple trace (node names + hierarchy only, no input/output).
 */
export function buildSimpleTrace(
  chatId: string,
  userPrompt: string,
  traceNodes: CallTraceNode[],
  finalResponse: string
): CallTrace {
  const stripIO = (nodes: CallTraceNode[]): CallTraceNode[] =>
    nodes.map((n) => ({
      node_type: n.node_type,
      node_name: n.node_name,
      children: n.children ? stripIO(n.children) : undefined,
    }));

  return {
    chat_id: chatId,
    timestamp: new Date().toISOString(),
    mode: 'simple',
    user_prompt: userPrompt,
    trace: stripIO(traceNodes),
    final_response: finalResponse,
  };
}

/**
 * Build a detailed trace (includes input/output at every node).
 */
export function buildDetailTrace(
  chatId: string,
  userPrompt: string,
  traceNodes: CallTraceNode[],
  finalResponse: string
): CallTrace {
  return {
    chat_id: chatId,
    timestamp: new Date().toISOString(),
    mode: 'detail',
    user_prompt: userPrompt,
    trace: traceNodes,
    final_response: finalResponse,
  };
}

/**
 * Save log files to the logs directory.
 * Directory structure: logs/YYYY/MM/DD/{chatId}/
 * File naming: {sequence}-simple.json, {sequence}-detail.json
 *
 * In a browser environment, logs are stored in localStorage and auto-downloaded.
 * The download path mirrors the target directory structure:
 *   logs/YYYY/MM/DD/{chatId}/{sequence}-simple.json
 *   logs/YYYY/MM/DD/{chatId}/{sequence}-detail.json
 */
export async function saveLogs(
  chatId: string,
  sequence: number,
  simpleTrace: CallTrace,
  detailTrace?: CallTrace,
  downloadLog?: boolean
): Promise<void> {
  const datePath = getDatePath();
  const seq = padSequence(sequence);

  // Store in localStorage under logs/YYYY/MM/DD/{chatId}
  const logKey = `logs/${datePath}/${chatId}`;
  const existingLogs = JSON.parse(localStorage.getItem(logKey) || '[]');

  existingLogs.push({
    sequence,
    simpleTrace,
    detailTrace: detailTrace || null,
    savedAt: new Date().toISOString(),
  });

  localStorage.setItem(logKey, JSON.stringify(existingLogs));

  console.log(`[LogService] Saved logs for chat ${chatId}, sequence ${seq}`);
  console.log(`[LogService] Simple trace:`, simpleTrace);
  if (detailTrace) {
    console.log(`[LogService] Detail trace:`, detailTrace);
  }

  // Only download log files if the user opted in
  if (downloadLog) {
    autoDownloadLogs(chatId, sequence, simpleTrace, detailTrace);
  }
}

/**
 * Automatically download log files as JSON after each conversation turn.
 * Files are saved to the browser's default download directory with a path prefix
 * that mirrors the target structure: logs/YYYY/MM/DD/{chatId}/{sequence}-{mode}.json
 */
function autoDownloadLogs(
  chatId: string,
  sequence: number,
  simpleTrace: CallTrace,
  detailTrace?: CallTrace
): void {
  const datePath = getDatePath();
  const seq = padSequence(sequence);

  const downloadJSON = (filename: string, data: unknown) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Download to logs/YYYY/MM/DD/{chatId}/{sequence}-simple.json
  downloadJSON(
    `logs/${datePath}/${chatId}/${seq}-simple.json`,
    simpleTrace
  );

  // Download detail trace if available
  if (detailTrace) {
    downloadJSON(
      `logs/${datePath}/${chatId}/${seq}-detail.json`,
      detailTrace
    );
  }

  console.log(`[LogService] Auto-downloaded logs for chat ${chatId}, sequence ${seq}`);
}

/**
 * Retrieve logs for a specific chat.
 */
export function getLogsForChat(_chatId: string): unknown[] {
  const datePath = getDatePath();
  const logKey = `logs/${datePath}/${_chatId}`;
  return JSON.parse(localStorage.getItem(logKey) || '[]');
}

/**
 * Export logs as downloadable JSON files.
 */
export function exportLogs(_chatId: string, sequence: number, simpleTrace: CallTrace, detailTrace?: CallTrace): void {
  const seq = padSequence(sequence);

  const downloadJSON = (filename: string, data: unknown) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  downloadJSON(`${seq}-simple.json`, simpleTrace);
  if (detailTrace) {
    downloadJSON(`${seq}-detail.json`, detailTrace);
  }
}
