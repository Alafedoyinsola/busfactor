/**
 * Seed (and remove) the demo scenario in a Jira project.
 *
 * DEVELOPMENT ONLY — see assertDemoAllowed(). Everything runs asUser(), so Jira applies the
 * signed-in user's own permissions to every create, transition and delete.
 *
 * Steps:
 *   1. Map the scenario's roles to real, assignable people on the site.
 *   2. Bulk-create the issues (Jira accepts up to 50 per request).
 *   3. Move each issue to the right status (Done / In Progress) via its workflow transitions.
 *      This is slow, so it's done by continueDemo() in rounds that each fit inside the
 *      25-second resolver limit; the page keeps calling it until nothing is left.
 *
 * Note: Jira doesn't let apps backdate created/resolved dates, so every seeded issue is
 * "recent". That's fine: the scoring compares people with each other, not with the calendar.
 */
import { asUser, getAppContext, route } from '@forge/api';
import { CAST, DEMO_LABEL, ISSUES } from './scenario';

const BULK_LIMIT = 50;
const PARALLEL = 8; // concurrent transition/delete requests; keeps us well under rate limits

/** Throws unless we're in the development environment. Demo data must never reach customers. */
export function assertDemoAllowed() {
  const { environmentType } = getAppContext();
  if (environmentType !== 'DEVELOPMENT') {
    throw new Error('Demo data tools are only available in the development environment.');
  }
}

async function jira(path, options) {
  const response = await asUser().requestJira(path, options);
  if (!response.ok) {
    throw new Error(`Jira request failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  }
  return response.status === 204 ? null : response.json();
}

async function hasPermission(projectKey, permission) {
  const params = new URLSearchParams({ projectKey, permissions: permission });
  const { permissions = {} } = await jira(route`/rest/api/3/mypermissions?${params}`);
  return Boolean(permissions[permission] && permissions[permission].havePermission);
}

/** Run async work over a list with limited concurrency. */
async function inBatches(items, worker) {
  const results = [];
  for (let i = 0; i < items.length; i += PARALLEL) {
    results.push(...(await Promise.all(items.slice(i, i + PARALLEL).map(worker))));
  }
  return results;
}

/**
 * Issues previously created by the seeder in this project (by label).
 * Returns keys, or { key, summary } objects when withSummary is true.
 */
async function findDemoIssues(projectKey, withSummary = false) {
  const params = new URLSearchParams({
    jql: `project = "${projectKey}" AND labels = "${DEMO_LABEL}"`,
    fields: 'summary',
    maxResults: '100',
  });
  const body = await jira(route`/rest/api/3/search/jql?${params}`);
  return (body.issues || []).map((issue) => (withSummary ? { key: issue.key, summary: issue.fields.summary } : issue.key));
}

/**
 * Map each scenario role (emma, kevin, ...) to a real accountId.
 * Uses the preferred display name when present, otherwise the next unused real person.
 */
async function resolveCast(projectKey) {
  const params = new URLSearchParams({ project: projectKey, maxResults: '100' });
  const users = await jira(route`/rest/api/3/user/assignable/search?${params}`);
  // Skip apps and obvious bot/service accounts.
  const people = users.filter(
    (u) => u.accountType === 'atlassian' && u.active !== false && !/bot|bitbucket|automation/i.test(u.displayName)
  );

  const cast = {};
  const used = new Set();
  for (const [role, name] of Object.entries(CAST)) {
    const match = people.find((u) => u.displayName === name && !used.has(u.accountId));
    if (match) {
      cast[role] = match;
      used.add(match.accountId);
    }
  }
  for (const role of Object.keys(CAST)) {
    if (cast[role]) continue;
    const fallback = people.find((u) => !used.has(u.accountId));
    if (!fallback) throw new Error(`Not enough assignable people in ${projectKey} for the demo (need ${Object.keys(CAST).length}).`);
    cast[role] = fallback;
    used.add(fallback.accountId);
  }
  return cast;
}

/** Issue type name -> id for this project, falling back to Task (or the first type). */
async function resolveIssueTypes(projectKey) {
  const body = await jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
  const types = (body.issueTypes || body.values || []).filter((t) => !t.subtask);
  const byName = Object.fromEntries(types.map((t) => [t.name, t.id]));
  const fallback = byName.Task || (types[0] && types[0].id);
  if (!fallback) throw new Error(`Project ${projectKey} has no issue types the demo can use.`);
  return (name) => byName[name] || fallback;
}

// Resolvers time out after 25 seconds; stop starting new work well before that.
const TIME_BUDGET_MS = 17000;

/** What status category each seeded issue should end up in, keyed by summary. */
const TARGET_CATEGORY = Object.fromEntries(
  ISSUES.map(([, , status, , summary]) => [summary, status === 'done' ? 'done' : status === 'progress' ? 'indeterminate' : 'new'])
);

/** Find the transition (if any) that moves an issue into the given status category. */
async function findTransition(issueKey, categoryKey) {
  const { transitions = [] } = await jira(route`/rest/api/3/issue/${issueKey}/transitions`);
  return transitions.find((t) => t.to && t.to.statusCategory && t.to.statusCategory.key === categoryKey) || null;
}

async function applyTransition(issueKey, transitionId) {
  await jira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transition: { id: transitionId } }),
  });
}

/**
 * Move seeded issues towards their target status, within the time budget.
 * Issues that start in the same status share a workflow step, so we look up the transition
 * once per (current status -> target category) pair and reuse its id.
 * Returns { remaining, skipped }; call again while remaining > 0.
 */
export async function continueDemo(projectKey) {
  assertDemoAllowed();
  const startedAt = Date.now();

  const params = new URLSearchParams({
    jql: `project = "${projectKey}" AND labels = "${DEMO_LABEL}"`,
    fields: 'summary,status',
    maxResults: '100',
  });
  const { issues = [] } = await jira(route`/rest/api/3/search/jql?${params}`);

  const pending = issues
    .map((issue) => ({
      key: issue.key,
      statusId: issue.fields.status.id,
      current: issue.fields.status.statusCategory.key,
      target: TARGET_CATEGORY[issue.fields.summary] || 'new',
    }))
    .filter((issue) => issue.target !== 'new' && issue.current !== issue.target);

  const transitionCache = new Map(); // `${statusId}->${target}` -> transition id (or null)
  let skipped = 0;
  let index = 0;

  while (index < pending.length && Date.now() - startedAt < TIME_BUDGET_MS) {
    const batch = pending.slice(index, index + PARALLEL);
    index += batch.length;

    // Resolve any transitions we haven't seen yet (one lookup per status/target pair).
    for (const issue of batch) {
      const cacheKey = `${issue.statusId}->${issue.target}`;
      if (!transitionCache.has(cacheKey)) {
        const transition = await findTransition(issue.key, issue.target);
        transitionCache.set(cacheKey, transition ? transition.id : null);
      }
    }

    await Promise.all(
      batch.map(async (issue) => {
        const transitionId = transitionCache.get(`${issue.statusId}->${issue.target}`);
        if (!transitionId) {
          skipped += 1; // the workflow has no direct path; leave it rather than fail
          return;
        }
        try {
          await applyTransition(issue.key, transitionId);
        } catch (error) {
          console.warn(`Could not transition ${issue.key}: ${error.message}`);
          skipped += 1;
        }
      })
    );
  }

  return { remaining: pending.length - index, skipped };
}

export async function seedDemo(projectKey) {
  assertDemoAllowed();

  const existing = await findDemoIssues(projectKey);
  if (existing.length > 0) {
    // Already seeded (perhaps interrupted): don't create duplicates, just let the page resume
    // setting statuses via continueDemo().
    return { created: 0, existing: existing.length, remaining: existing.length };
  }

  const [cast, issueTypeId, canSetReporter] = await Promise.all([
    resolveCast(projectKey),
    resolveIssueTypes(projectKey),
    hasPermission(projectKey, 'MODIFY_REPORTER'),
  ]);

  // 1. Bulk-create.
  const created = [];
  for (let i = 0; i < ISSUES.length; i += BULK_LIMIT) {
    const chunk = ISSUES.slice(i, i + BULK_LIMIT);
    const body = await jira(route`/rest/api/3/issue/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        issueUpdates: chunk.map(([label, role, , type, summary]) => ({
          fields: {
            project: { key: projectKey },
            issuetype: { id: issueTypeId(type) },
            summary,
            labels: [label, DEMO_LABEL],
            assignee: { accountId: cast[role].accountId },
            // Setting someone else as reporter needs the "Modify reporter" permission; without
            // it Jira makes the signed-in user the reporter, which the story tolerates.
            ...(canSetReporter ? { reporter: { accountId: cast.pm.accountId } } : {}),
          },
        })),
      }),
    });
    if (body.errors && body.errors.length) {
      const first = body.errors[0];
      throw new Error(`Some demo issues could not be created: ${JSON.stringify(first.elementErrors || first).slice(0, 300)}`);
    }
    chunk.forEach(([, , status], j) => created.push({ key: body.issues[j].key, status }));
  }

  // 2. Statuses are set afterwards by continueDemo(), in rounds that fit the time limit.
  return {
    created: created.length,
    remaining: created.filter(({ status }) => status !== 'todo').length,
    cast: Object.fromEntries(Object.entries(cast).map(([role, u]) => [role, u.displayName])),
  };
}

/**
 * Delete only issues we seeded. Irreversible, so the UI asks first.
 * SECURITY: anyone who can edit issues could add the demo label to a real issue, so an issue
 * must carry the label AND have exactly one of the scenario's summaries to be deleted.
 */
export async function removeDemo(projectKey) {
  assertDemoAllowed();
  const scenarioSummaries = new Set(ISSUES.map(([, , , , summary]) => summary));
  const keys = (await findDemoIssues(projectKey, true))
    .filter((issue) => scenarioSummaries.has(issue.summary))
    .map((issue) => issue.key);
  if (keys.length && !(await hasPermission(projectKey, 'DELETE_ISSUES'))) {
    throw new Error(`You need the "Delete work items" permission in ${projectKey} to remove demo data.`);
  }
  await inBatches(keys, (key) => jira(route`/rest/api/3/issue/${key}`, { method: 'DELETE' }));
  return { deleted: keys.length };
}
