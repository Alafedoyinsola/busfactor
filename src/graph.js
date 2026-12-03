/**
 * Teamwork Graph enrichment (optional).
 *
 * Bus Factor's core scoring uses Jira only. Teamwork Graph adds a cross-product view of an
 * expert: which Confluence pages they created or worked on. That answers a key handover
 * question — "is any of this written down?" — and gives the Rovo interview real documents to
 * ask about.
 *
 * Design rules:
 *   - Always asUser(): Teamwork Graph can't be called as the app, and results are
 *     permission-filtered to what the signed-in user may see anyway.
 *   - Never throw. The graph is a Preview API and admins can withhold its scopes, so every
 *     failure becomes { available: false } and the rest of the app carries on.
 *   - Uses a *curated* query (atlassianUserWorkQuery), so there's no Cypher registration step.
 */
import { asUser } from '@forge/api';
import { extractConfluencePages } from './engine/graph';
import { isSampleAccount } from './engine/personas';

// Operation names must follow `<company>_<operation>` or the Teamwork Graph API rejects them.
const EXPERT_WORK_QUERY = `
query busfactor_expertWork($userId: ID!, $after: String) {
  atlassianUserWorkQuery(userId: $userId, first: 25, after: $after) {
    edges {
      node {
        __typename
        ... on ConfluencePage {
          id
          title
          webUrl
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`;

const ACCOUNT_ID_PATTERN = /^[a-zA-Z0-9:_-]{1,128}$/;
const MAX_PAGES = 4; // up to 100 recent work items per person; keeps us well inside time limits

/**
 * Confluence pages a person has worked on, according to Teamwork Graph.
 * Returns { available: true, pages, more } or { available: false, reason }.
 */
export async function confluencePagesFor(accountId) {
  if (typeof accountId !== 'string' || !ACCOUNT_ID_PATTERN.test(accountId)) {
    return { available: false, reason: 'invalid-account' };
  }
  // Sample people (built-in sample data) aren't real accounts, so there's nothing to look up.
  if (isSampleAccount(accountId)) return { available: false, reason: 'sample-person' };
  try {
    // The work query mixes Jira issues and Confluence pages, 25 per page, most recent first.
    // A busy engineer's first pages can be all Jira, so we read up to MAX_PAGES pages before
    // concluding anything about their documentation.
    const pages = [];
    const seenTitles = new Set();
    let after = null;
    let itemsScanned = 0;
    let more = false;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const response = await asUser().requestTeamworkGraph(EXPERT_WORK_QUERY, {
        userId: `ari:cloud:identity::user/${accountId}`,
        after,
      });
      // The SDK returns a fetch-style Response; be tolerant of a plain object too.
      const body = response && typeof response.json === 'function' ? await response.json() : response;
      const data = body && body.data;
      const errors = (body && body.errors) || [];
      if (errors.length) {
        // Keep the diagnostic small: code + message only (no user data).
        console.warn(
          `Teamwork Graph errors: ${JSON.stringify(errors.map((e) => ({ code: e.extensions && (e.extensions.code || e.extensions.errorType), message: e.message })))}`
        );
      }
      // Any error means we can't trust an empty list: "unknown" must never be shown as
      // "this person has no documentation".
      if (errors.length || !data || !data.atlassianUserWorkQuery) {
        return { available: false, reason: errors.length ? 'graph-error' : 'no-data' };
      }

      const connection = data.atlassianUserWorkQuery;
      itemsScanned += (connection.edges || []).length;
      for (const found of extractConfluencePages(data)) {
        if (!seenTitles.has(found.title)) {
          seenTitles.add(found.title);
          pages.push(found);
        }
      }
      more = Boolean(connection.pageInfo && connection.pageInfo.hasNextPage);
      after = connection.pageInfo && connection.pageInfo.endCursor;
      if (!more || !after) break;
    }

    console.log(`Teamwork Graph: scanned ${itemsScanned} items, found ${pages.length} Confluence pages`);
    // `more` = we stopped before the end, so "no pages found" only covers the recent items.
    return { available: true, pages, more, itemsScanned };
  } catch (error) {
    console.warn(`Teamwork Graph call failed: ${error.message}`);
    return { available: false, reason: 'error' };
  }
}
