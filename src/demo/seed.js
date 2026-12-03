/**
 * Load (and remove) the built-in sample data in a Jira project.
 *
 * Available in every environment, to project/Jira admins only (checked in index.js), so that
 * anyone trying Bus Factor — including hackathon judges on an empty test site — can see it work.
 * Everything runs asUser(), so Jira applies the signed-in user's own permissions to every
 * create, transition and delete.
 *
 * Safety: sample issues are created UNASSIGNED. Their people are virtual "sample people" named
 * in labels (see ../engine/personas.js), so nobody real is assigned work or notified, and the
 * sample works on a site with a single user.
 *
 * Steps:
 *   1. Bulk-create the issues (Jira accepts up to 50 per request).
 *   2. Move each issue to the right status (Done / In Progress) via its workflow transitions.
 *      This is slow, so it's done by continueDemo() in rounds that each fit inside the
 *      25-second resolver limit; the page keeps calling it until nothing is left.
 *
 * Note: Jira doesn't let apps backdate created/resolved dates, so every sample issue is
 * "recent". That's fine: the scoring compares people with each other, not with the calendar.
 */
import { asUser, route } from '@forge/api';
import { raisedLabel, workedLabel } from '../engine/personas';
import { DEMO_LABEL, ISSUES } from './scenario';

const BULK_LIMIT = 50;
const PARALLEL = 8; // concurrent transition/delete requests; keeps us well under rate limits

// Resolvers time out after 25 seconds; stop starting new work well before that.
const TIME_BUDGET_MS = 17000;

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

/** Issue type name -> id for this project, falling back to Task (or the first type). */
async function resolveIssueTypes(projectKey) {
  const body = await jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
  const types = (body.issueTypes || body.values || []).filter((t) => !t.subtask);
  const byName = Object.fromEntries(types.map((t) => [t.name, t.id]));
  const fallback = byName.Task || (types[0] && types[0].id);
  if (!fallback) throw new Error(`Project ${projectKey} has no issue types the sample data can use.`);
  return (name) => byName[name] || fallback;
}

/** What status category each sample issue should end up in, keyed by summary. */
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
 * Move sample issues towards their target status, within the time budget.
 * Issues that start in the same status share a workflow step, so we look up the transition
 * once per (current status -> target category) pair and reuse its id.
 * Returns { remaining, skipped }; call again while remaining > 0.
 */
export async function continueDemo(projectKey) {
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
  const existing = await findDemoIssues(projectKey);
  if (existing.length > 0) {
    // Already loaded (perhaps interrupted): don't create duplicates, just let the page resume
    // setting statuses via continueDemo().
    return { created: 0, existing: existing.length, remaining: existing.length };
  }

  const issueTypeId = await resolveIssueTypes(projectKey);

  // Build the create requests. `assignee: null` is explicit: leaving it out would let Jira apply
  // the project's default assignee, which would assign sample work to a real person.
  const buildUpdates = (chunk, withAssigneeField) =>
    chunk.map(([label, role, , type, summary]) => ({
      fields: {
        project: { key: projectKey },
        issuetype: { id: issueTypeId(type) },
        summary,
        labels: [label, DEMO_LABEL, workedLabel(role), raisedLabel('pm')],
        ...(withAssigneeField ? { assignee: null } : {}),
      },
    }));

  const created = [];
  for (let i = 0; i < ISSUES.length; i += BULK_LIMIT) {
    const chunk = ISSUES.slice(i, i + BULK_LIMIT);
    const post = (withAssigneeField) =>
      jira(route`/rest/api/3/issue/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueUpdates: buildUpdates(chunk, withAssigneeField) }),
      });

    let body;
    try {
      body = await post(true);
    } catch (error) {
      // Some projects don't allow unassigned issues; fall back to the project default.
      body = await post(false);
    }
    if (body.errors && body.errors.length) {
      const first = body.errors[0];
      throw new Error(`Some sample issues could not be created: ${JSON.stringify(first.elementErrors || first).slice(0, 300)}`);
    }
    chunk.forEach(([, , status], j) => created.push({ key: body.issues[j].key, status }));
  }

  // Statuses are set afterwards by continueDemo(), in rounds that fit the time limit.
  return { created: created.length, remaining: created.filter(({ status }) => status !== 'todo').length };
}

/**
 * Delete only issues we created. Irreversible, so the UI asks first.
 * SECURITY: anyone who can edit issues could add the sample label to a real issue, so an issue
 * must carry the label AND have exactly one of the scenario's summaries to be deleted.
 */
export async function removeDemo(projectKey) {
  const scenarioSummaries = new Set(ISSUES.map(([, , , , summary]) => summary));
  const keys = (await findDemoIssues(projectKey, true))
    .filter((issue) => scenarioSummaries.has(issue.summary))
    .map((issue) => issue.key);
  if (keys.length && !(await hasPermission(projectKey, 'DELETE_ISSUES'))) {
    throw new Error(`You need the "Delete work items" permission in ${projectKey} to remove sample data.`);
  }
  await inBatches(keys, (key) => jira(route`/rest/api/3/issue/${key}`, { method: 'DELETE' }));
  return { deleted: keys.length };
}
