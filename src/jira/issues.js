/**
 * Helpers for reading Jira data.
 *
 * Most functions take a `requester`, which is either `asUser()` or `asApp()` from
 * @forge/api. Passing it in (rather than choosing inside) keeps the authorization decision
 * visible at the call site:
 *   - asUser(): Jira only returns what the signed-in user can see. Used from the UI and Rovo.
 *   - asApp():  the app's own identity. Only used by the nightly scan, which has no user.
 */
import { asUser, route } from '@forge/api';

// Only the fields the scoring engine reads. Asking for fewer fields keeps responses small.
const FIELDS = ['components', 'labels', 'parent', 'assignee', 'reporter', 'status', 'resolutiondate', 'created', 'updated', 'comment'];

// Safety limits so one huge project can't blow the function's time budget.
const PAGE_SIZE = 100;
export const MAX_ISSUES = 1000;
const MAX_PROJECTS = 50;


/** Project keys are short upper-case identifiers. Reject anything else before using it in JQL. */
export function isValidProjectKey(key) {
  return typeof key === 'string' && /^[A-Z][A-Z0-9_]{0,254}$/.test(key);
}

/**
 * Fetch the issues for one project, following pagination via `nextPageToken`.
 * Returns { issues, truncated } where truncated=true means we stopped at MAX_ISSUES.
 */
export async function fetchProjectIssues(requester, projectKey) {
  if (!isValidProjectKey(projectKey)) throw new Error(`Invalid project key: ${projectKey}`);

  const issues = [];
  let nextPageToken;

  do {
    // URLSearchParams handles all the escaping; `route` accepts it as the query string.
    // No date filter here: the scoring engine looks back 12 months from the project's most
    // recent activity (not from today), so quiet projects still get a meaningful report.
    //
    // SECURITY: `level IS EMPTY` excludes issues protected by an issue security level. Reports
    // are cached and shown to everyone who can browse the project (and the nightly scan reads
    // as the app), so restricted issues must never contribute names, labels or keys to them.
    const params = new URLSearchParams({
      jql: `project = "${projectKey}" AND level IS EMPTY ORDER BY updated DESC`,
      fields: FIELDS.join(','),
      maxResults: String(PAGE_SIZE),
    });
    if (nextPageToken) params.set('nextPageToken', nextPageToken);

    const response = await requester.requestJira(route`/rest/api/3/search/jql?${params}`);
    if (!response.ok) {
      throw new Error(`Jira search failed (${response.status}): ${await response.text()}`);
    }
    const body = await response.json();
    issues.push(...(body.issues || []));
    nextPageToken = body.nextPageToken;
  } while (nextPageToken && issues.length < MAX_ISSUES);

  return { issues: issues.slice(0, MAX_ISSUES), truncated: Boolean(nextPageToken) };
}

/**
 * Does the signed-in user have a permission on a project? Used as an explicit authorization
 * check before we hand out data that was computed earlier with asApp() and cached.
 */
export async function userHasProjectPermission(projectKey, permission) {
  const params = new URLSearchParams({ projectKey, permissions: permission });
  const response = await asUser().requestJira(route`/rest/api/3/mypermissions?${params}`);
  if (!response.ok) return false;
  const body = await response.json();
  return Boolean(body.permissions && body.permissions[permission] && body.permissions[permission].havePermission);
}

/**
 * Can the signed-in user manage Bus Factor settings for this project (the away list, demo
 * tools)? True for project administrators and for Jira administrators.
 */
export async function userCanManageProject(projectKey) {
  const params = new URLSearchParams({ projectKey, permissions: 'ADMINISTER_PROJECTS,ADMINISTER' });
  const response = await asUser().requestJira(route`/rest/api/3/mypermissions?${params}`);
  if (!response.ok) return false;
  const { permissions = {} } = await response.json();
  return Boolean(
    (permissions.ADMINISTER_PROJECTS && permissions.ADMINISTER_PROJECTS.havePermission) ||
      (permissions.ADMINISTER && permissions.ADMINISTER.havePermission)
  );
}

/** List the projects the app can see (nightly scan only — runs as the app). */
export async function listProjectKeys(requester) {
  const keys = [];
  let startAt = 0;
  while (keys.length < MAX_PROJECTS) {
    const params = new URLSearchParams({ startAt: String(startAt), maxResults: '50' });
    const response = await requester.requestJira(route`/rest/api/3/project/search?${params}`);
    if (!response.ok) throw new Error(`Project search failed (${response.status})`);
    const body = await response.json();
    const values = body.values || [];
    keys.push(...values.map((p) => p.key));
    if (body.isLast || values.length === 0) break;
    startAt += values.length;
  }
  return keys.slice(0, MAX_PROJECTS);
}
