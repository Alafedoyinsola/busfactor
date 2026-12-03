/**
 * Helpers for Atlassian Document Format (ADF), the JSON format Jira uses for rich text such as
 * issue descriptions. Pure functions (no Forge calls) so they can be unit tested.
 *
 *   adfToText(doc)      ADF -> plain text (to show the Rovo agent what an issue is about)
 *   textToAdf(text)     simple Markdown-ish text -> ADF (to write the handover epic description)
 */

/** Flatten an ADF document into plain text, keeping paragraph breaks. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return (node.attrs && node.attrs.text) || '';
  const children = (node.content || []).map(adfToText).join('');
  const blocks = ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote', 'rule'];
  return blocks.includes(node.type) ? `${children}\n` : children;
}

/** Plain text, whitespace-collapsed and cut to `max` characters. */
export function summariseText(text, max = 400) {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Convert simple Markdown-ish text into ADF. Supported, because that's what the Rovo agent
 * writes in practice:
 *   "# Title" / "## Section" / "### Sub"  -> headings
 *   "- item" / "* item" / "1. item"       -> bullet / numbered lists
 *   blank line                            -> paragraph break
 *   "**bold**"                            -> bold text
 * Anything else becomes a plain paragraph. Text is never interpreted as HTML, so there is
 * nothing to escape: ADF is JSON.
 */
export function textToAdf(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const content = [];
  let paragraph = [];
  let list = null; // { type: 'bulletList' | 'orderedList', items: [] }

  const flushParagraph = () => {
    if (paragraph.length) {
      content.push({ type: 'paragraph', content: inline(paragraph.join(' ')) });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      content.push({
        type: list.type,
        content: list.items.map((item) => ({ type: 'listItem', content: [{ type: 'paragraph', content: inline(item) }] })),
      });
      list = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);

    if (!line) {
      flushParagraph();
      flushList();
    } else if (heading) {
      flushParagraph();
      flushList();
      content.push({ type: 'heading', attrs: { level: heading[1].length + 1 }, content: inline(heading[2]) });
    } else if (bullet || numbered) {
      flushParagraph();
      const type = bullet ? 'bulletList' : 'orderedList';
      if (list && list.type !== type) flushList();
      if (!list) list = { type, items: [] };
      list.items.push((bullet || numbered)[1]);
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();

  return { type: 'doc', version: 1, content: content.length ? content : [{ type: 'paragraph', content: [] }] };
}

/** Split a line into ADF text nodes, turning **bold** into strong marks. Empty text nodes are invalid ADF. */
function inline(text) {
  const nodes = [];
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (!part) continue;
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    nodes.push(bold ? { type: 'text', text: bold[1], marks: [{ type: 'strong' }] } : { type: 'text', text: part });
  }
  return nodes;
}

/**
 * Split the agent's task list (one task per line, optional "-", "*" or "1." prefixes) into
 * clean summaries. Jira summaries are limited to 255 characters.
 */
export function parseTaskList(text, max = 10) {
  return String(text || '')
    .split(/\r?\n|;/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .map((line) => (line.length > 250 ? `${line.slice(0, 249)}…` : line))
    .slice(0, max);
}
