/**
 * Document parsing / comparison helpers for email_agent tool handlers.
 * - wordParse: Word (.docx) requirement doc -> structured sections.
 * - htmlDiff: line-level diff between two HTML/text blobs, with a naive
 *   classification of each changed block as "content" (variables/wording -
 *   must fix) vs "format" (whitespace/indentation only - can be ignored per
 *   the review rule in email_agent.md).
 */
import mammoth from 'mammoth';
import { diffLines } from 'diff';

/**
 * Parse a .docx file into a list of sections split by heading-like lines
 * (markdown headings produced by mammoth's style map, or lines that are
 * short/ALL-looking titles). This is a first-pass heuristic; refine once
 * tested against real word docs.
 */
export async function wordParse(wordPath) {
  const result = await mammoth.convertToMarkdown({ path: wordPath });
  const markdown = result.value;
  const warnings = (result.messages || []).map((m) => m.message);

  const lines = markdown.split('\n');
  const sections = [];
  let current = { title: '(intro)', text: [] };

  for (const line of lines) {
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    if (headingMatch) {
      if (current.text.length > 0 || current.title !== '(intro)') {
        sections.push({ title: current.title, text: current.text.join('\n').trim() });
      }
      current = { title: headingMatch[2].trim(), text: [] };
    } else {
      current.text.push(line);
    }
  }
  sections.push({ title: current.title, text: current.text.join('\n').trim() });

  return {
    sections: sections.filter((s) => s.text || s.title !== '(intro)'),
    rawMarkdown: markdown,
    warnings,
  };
}

const FORMAT_ONLY_REGEX = /^\s*$/;

function classifyBlock(added, removed) {
  const normalize = (s) => s.replace(/\s+/g, ' ').trim();
  if (normalize(added) === normalize(removed)) return 'format';
  if (FORMAT_ONLY_REGEX.test(added) && FORMAT_ONLY_REGEX.test(removed)) return 'format';
  return 'content';
}

/**
 * Compare two text blobs line-by-line and return classified diff blocks.
 */
export function htmlDiff(contentA, contentB) {
  const parts = diffLines(contentA || '', contentB || '');
  const diffBlocks = [];
  let lineCursor = 1;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part.added && !part.removed) {
      lineCursor += part.count || 0;
      continue;
    }
    // Pair up adjacent removed/added parts as a single "before -> after" block.
    let before = '';
    let after = '';
    if (part.removed) {
      before = part.value;
      const next = parts[i + 1];
      if (next && next.added) {
        after = next.value;
        i++;
      }
    } else if (part.added) {
      after = part.value;
    }
    const lineCount = Math.max(before.split('\n').length, after.split('\n').length);
    diffBlocks.push({
      type: classifyBlock(after, before),
      lineRange: [lineCursor, lineCursor + lineCount - 1],
      before: before.trimEnd(),
      after: after.trimEnd(),
    });
    lineCursor += lineCount;
  }
  return {
    identical: diffBlocks.length === 0,
    diffBlocks,
  };
}
