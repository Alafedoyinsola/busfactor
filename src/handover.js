/**
 * Handover planning for the Rovo agent.
 *
 *   getHandoverContext(payload)   Rovo action "get-handover-context" (GET)
 *     -> who the expert and backup are for one knowledge area, plus the expert's real issues
 *        (summary + short description) so the agent can ask grounded interview questions.
 *
 *   createHandoverPlan(payload)   Rovo action "create-handover-plan" (CREATE)
 *     -> creates a "Handover: <area>" epic holding the write-up, and child tasks assigned
 *        to the backup person.
 *
 * Both run asUser(): Jira enforces the chatting user's own permissions on every read/write.
 * All inputs come from the LLM, so each one is validated before use.
 */
import { asUser, route } from '@forge/api';
import { isSampleAccount } from './engine/personas';
import { findArea } from './engine/scoring';
import { confluencePagesFor } from './graph';
import { adfToText, parseTaskList, summariseText, textToAdf } from './jira/adf';
import { loadReportForUser, projectKeyFromAction } from './service';

// Marks issues created by the handover agent (handy for JQL and dashboards).
export const HANDOVER_LABEL = 'bf-handover';
const MAX_WRITEUP_CHARS = 20000;

async function jira(path, options) {
  const response = await asUser().requestJira(path, options);
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body && (body.errorMessages || []).concat(Object.values(body.errors || {})).join('; ');
    throw new Error(`Jira returned ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  return body;
}

/** Fetch summary/status/description for a handful of issue keys. */
async function fetchIssueDetails(keys) {
  if (!keys.length) return [];
  const safeKeys = keys.filter((k) => /^[A-Z][A-Z0-9_]*-\d+$/.test(k));
  const params = new URLSearchParams({
    jql: `key in (${safeKeys.join(',')}) ORDER BY updated DESC`,
    fields: 'summary,status,description,issuetype',
    maxResults: String(safeKeys.length),
  });
  const { issues = [] } = await jira(route`/rest/api/3/search/jql?${params}`);
  return issues.map((issue) => ({
    key: issue.key,
    summary: issue.fields.summary,
    type: issue.fields.issuetype && issue.fields.issuetype.name,
    status: issue.fields.status && issue.fields.status.name,
    description: summariseText(adfToText(issue.fields.description), 400) || '(no description)',
  }));
}

export async function getHandoverContext(payload) {
  const projectKey = projectKeyFromAction(payload);
  const { report, error } = await loadReportForUser(projectKey);
  if (error) return { error };

  const area = findArea(report.areas, payload && payload.area);
  if (!area) {
    return {
      error: 'I could not find that knowledge area. Ask the user which one they mean.',
      availableAreas: report.areas.map((a) => ({ area: a.name, risk: a.risk })),
    };
  }

  const expert = area.experts[0];
  // Jira evidence and the Teamwork Graph document footprint are independent: fetch together.
  const [workedOn, docs] = await Promise.all([
    fetchIssueDetails((expert && expert.evidence) || []),
    expert ? confluencePagesFor(expert.accountId) : Promise.resolve({ available: false }),
  ]);

  return {
    projectKey,
    area: area.name,
    risk: area.risk,
    busFactor: area.busFactor,
    issuesInArea: area.issueCount,
    expert: expert ? { name: expert.displayName, accountId: expert.accountId, knowledgeShare: expert.share, awayNow: area.awayExperts.includes(expert.accountId) } : null,
    suggestedBackup: area.backup ? { name: area.backup.displayName, accountId: area.backup.accountId, knowledgeShare: area.backup.share } : null,
    otherContributors: area.contributors
      .filter((p) => (!expert || p.accountId !== expert.accountId) && (!area.backup || p.accountId !== area.backup.accountId))
      .map((p) => ({
        name: p.displayName,
        knowledgeShare: p.share,
        resolved: p.resolved,
        // false = only reported/commented: not a candidate backup
        handsOn: p.resolved + p.assigned > 0,
      })),
    expertsRecentWork: workedOn,
    // From Teamwork Graph: Confluence pages the expert has worked on (any space). Absent when
    // the graph is unavailable; an empty list means nothing they've written was found.
    expertsConfluencePages: docs.available ? docs.pages.slice(0, 10).map((p) => p.title) : undefined,
    documentationNote: !docs.available
      ? docs.reason === 'sample-person'
        ? 'This expert is a sample person from the built-in sample data, so there is no documentation to look up.'
        : 'Documentation footprint unavailable (Teamwork Graph not reachable).'
      : docs.pages.length === 0
        ? `No Confluence pages by this expert were found${docs.more ? ` in their ${docs.itemsScanned} most recent work items` : ''}: their knowledge appears to be undocumented.`
        : `Found ${docs.pages.length}${docs.more ? '+' : ''} Confluence pages this expert worked on.`,
  };
}

/** Pick an issue type id by preferred names, for this project. */
async function issueTypeIds(projectKey) {
  const body = await jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
  const types = body.issueTypes || body.values || [];
  const byName = (name) => types.find((t) => t.name.toLowerCase() === name && !t.subtask);
  const epic = byName('epic') || null;
  const task = byName('task') || byName('story') || types.find((t) => !t.subtask && t !== epic) || null;
  return { epicId: epic && epic.id, taskId: task && task.id };
}

export async function createHandoverPlan(payload) {
  const projectKey = projectKeyFromAction(payload);
  const { report, error } = await loadReportForUser(projectKey);
  if (error) return { error };

  const area = findArea(report.areas, payload && payload.area);
  if (!area) return { error: 'I could not find that knowledge area.', availableAreas: report.areas.map((a) => a.name) };

  const writeup = String((payload && payload.handoverNotes) || '').trim().slice(0, MAX_WRITEUP_CHARS);
  if (writeup.length < 40) return { error: 'The handover notes are too short. Finish the interview and summarise it first.' };

  const tasks = parseTaskList(payload && payload.tasks);
  if (!tasks.length) return { error: 'Give at least one handover task (one per line).' };

  // Who receives the tasks: a person the user named (looked up server-side among the project's
  // assignable people, so we never trust an account ID invented by the LLM), otherwise the
  // suggested backup. If neither exists the tasks are left unassigned for a lead to pick.
  const requestedName = payload && typeof payload.assigneeName === 'string' ? payload.assigneeName.trim() : '';
  let assigneeId = area.backup ? area.backup.accountId : null;
  let assigneeName = area.backup ? area.backup.displayName : null;
  // Sample people (built-in sample data) aren't real accounts and can't be assigned work.
  let sampleNote = null;
  if (isSampleAccount(assigneeId)) {
    sampleNote = `${assigneeName} is a sample person, so the tasks were left unassigned.`;
    assigneeId = null;
  }
  if (requestedName) {
    const match = await findAssignableUser(projectKey, requestedName);
    if (match.error) return { error: match.error, candidates: match.candidates };
    assigneeId = match.accountId;
    assigneeName = match.displayName;
  }

  const { epicId, taskId } = await issueTypeIds(projectKey);
  if (!taskId) return { error: `Project ${projectKey} has no issue type I can use for tasks.` };

  const expert = area.experts[0];
  const labels = [HANDOVER_LABEL];
  if (area.kind === 'label' && area.key) labels.push(area.key); // keeps the work inside the same area
  const components = area.kind === 'component' && area.key ? [{ name: area.key }] : undefined;

  // 1. The handover epic (falls back to a Task if the project has no Epic type).
  const epic = await jira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: epicId || taskId },
        summary: `Handover: ${area.name}${expert ? ` (from ${expert.displayName})` : ''}`.slice(0, 250),
        description: textToAdf(writeup),
        labels,
        ...(components ? { components } : {}),
        ...(expert && !isSampleAccount(expert.accountId) ? { assignee: { accountId: expert.accountId } } : {}),
      },
    }),
  });

  // 2. Child tasks for the backup. Only parent them when we really created an epic.
  //    Omitting `assignee` would make Jira apply the project's *default* assignee (often a bot
  //    or the project lead), so "nobody" is sent explicitly as null.
  const createTasks = (assigneeField) =>
    jira(route`/rest/api/3/issue/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        issueUpdates: tasks.map((summary) => ({
          fields: {
            project: { key: projectKey },
            issuetype: { id: taskId },
            summary,
            labels,
            ...(components ? { components } : {}),
            ...(epicId ? { parent: { key: epic.key } } : {}),
            ...assigneeField,
          },
        })),
      }),
    });

  let created;
  let unassignedNotAllowed = false;
  if (assigneeId) {
    created = await createTasks({ assignee: { accountId: assigneeId } });
  } else {
    try {
      created = await createTasks({ assignee: null });
    } catch (error) {
      // Some projects forbid unassigned issues; fall back to Jira's default assignee.
      unassignedNotAllowed = true;
      created = await createTasks({});
    }
  }

  return {
    handoverIssue: epic.key,
    handoverIssueType: epicId ? 'Epic' : 'Task',
    tasksCreated: (created.issues || []).map((i) => i.key),
    tasksFailed: (created.errors || []).length,
    assignedTo: assigneeId
      ? assigneeName
      : unassignedNotAllowed
        ? "the project's default assignee (this project doesn't allow unassigned work)"
        : sampleNote || 'nobody yet (no backup chosen; ask a lead to assign)',
    link: `/browse/${epic.key}`,
  };
}

/**
 * Resolve a person's name to an account ID among users who can be assigned work in this
 * project. Exact (case-insensitive) display-name match wins; otherwise a single partial match.
 */
async function findAssignableUser(projectKey, name) {
  const params = new URLSearchParams({ project: projectKey, query: name, maxResults: '20' });
  const users = (await jira(route`/rest/api/3/user/assignable/search?${params}`)).filter(
    (u) => u.accountType === 'atlassian' && u.active !== false
  );
  const lower = name.toLowerCase();
  const exact = users.filter((u) => u.displayName.toLowerCase() === lower);
  const pick = exact.length === 1 ? exact[0] : users.length === 1 ? users[0] : null;
  if (pick) return { accountId: pick.accountId, displayName: pick.displayName };
  return {
    error: users.length
      ? `More than one person matches "${name}". Ask the user which one they mean.`
      : `Nobody called "${name}" can be assigned work in ${projectKey}. Ask the user for another name.`,
    candidates: users.slice(0, 5).map((u) => u.displayName),
  };
}
