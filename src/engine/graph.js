/**
 * Pure helpers for Teamwork Graph responses (no Forge calls, so they're unit tested).
 */

/**
 * Pull the Confluence pages out of an atlassianUserWorkQuery response.
 * Deduplicates by id and drops pages without a title.
 */
export function extractConfluencePages(data) {
  const edges = (data && data.atlassianUserWorkQuery && data.atlassianUserWorkQuery.edges) || [];
  const seen = new Set();
  const pages = [];
  for (const edge of edges) {
    const node = edge && edge.node;
    if (!node || node.__typename !== 'ConfluencePage' || !node.title || seen.has(node.id)) continue;
    seen.add(node.id);
    pages.push({ title: node.title, url: node.webUrl || null });
  }
  return pages;
}
