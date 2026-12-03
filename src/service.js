/**
 * Glue between Jira, the scoring engine and Forge storage.
 *
 * Storage layout (Forge Key-Value Store, private to this app installation):
 *   report:<PROJECT>  -> the last computed report for a project
 *   away:<PROJECT>    -> array of accountIds currently marked "away / leaving" in that project
 */
import { kvs } from '@forge/kvs';
import { asUser } from '@forge/api';
import { buildReport, isHandsOn } from './engine/scoring';
import { fetchProjectIssues, isValidProjectKey, userHasProjectPermission } from './jira/issues';

// A cached report older than this is recomputed on demand.
export const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

export function isStale(report) {
  return !report || Date.now() - new Date(report.generatedAt).getTime() > STALE_AFTER_MS;
}

/**
 * Work out which project a Rovo action is about. The product context (the page the user is
 * on) is deterministic, so it wins over the LLM-extracted `projectKey` input.
 */
export function projectKeyFromAction(payload) {
  const contextKey = payload && payload.context && payload.context.jira && payload.context.jira.projectKey;
  const inputKey = payload && typeof payload.projectKey === 'string' ? payload.projectKey.trim().toUpperCase() : null;
  const key = contextKey || inputKey;
  return isValidProjectKey(key) ? key : null;
}

/**
 * Load the report for the signed-in user: checks they can browse the project, uses the cache
 * if fresh, otherwise recomputes as the user. Returns { report } or { error } for the agent.
 */
export async function loadReportForUser(projectKey) {
  if (!projectKey) {
    return { error: 'I need a Jira project key (for example "PAY") to analyse. Which project should I look at?' };
  }
  if (!(await userHasProjectPermission(projectKey, 'BROWSE_PROJECTS'))) {
    return { error: `You don't have access to project ${projectKey}, or it doesn't exist.` };
  }
  let report = await getCachedReport(projectKey);
  if (isStale(report)) report = await computeAndStoreReport(asUser(), projectKey);
  return { report: applyAwayList(report, await getAwayList(projectKey)) };
}

const reportKey = (projectKey) => `report:${projectKey}`;
const awayKey = (projectKey) => `away:${projectKey}`;

export async function getAwayList(projectKey) {
  return (await kvs.get(awayKey(projectKey))) || [];
}

export async function setAway(projectKey, accountId, isAway) {
  const current = new Set(await getAwayList(projectKey));
  if (isAway) current.add(accountId);
  else current.delete(accountId);
  const next = [...current];
  await kvs.set(awayKey(projectKey), next);
  return next;
}

export async function getCachedReport(projectKey) {
  return kvs.get(reportKey(projectKey));
}

/**
 * Fetch issues with the given requester, score them and cache the result.
 * Returns the fresh report.
 */
export async function computeAndStoreReport(requester, projectKey) {
  const [{ issues, truncated }, awayAccountIds] = await Promise.all([
    fetchProjectIssues(requester, projectKey),
    getAwayList(projectKey),
  ]);
  const report = { projectKey, truncated, ...buildReport(issues, { awayAccountIds }) };
  await kvs.set(reportKey(projectKey), report);
  return report;
}

/**
 * Re-apply the away list to a cached report without hitting Jira again.
 * We stored the full contributor list per area, so this is cheap.
 */
export function applyAwayList(report, awayAccountIds) {
  const away = new Set(awayAccountIds);
  const summary = { critical: 0, high: 0, medium: 0, low: 0, unknown: 0, exposedNow: 0 };
  const areas = report.areas.map((area) => {
    const baseRisk = area.baseRisk || area.risk;
    const awayExperts = area.experts.filter((p) => away.has(p.accountId)).map((p) => p.accountId);
    const exposedNow = awayExperts.length > 0 && baseRisk !== 'unknown';
    const risk = exposedNow && awayExperts.length === area.experts.length ? 'critical' : baseRisk;
    const backup =
      area.contributors.find(
        (p) => !area.experts.some((e) => e.accountId === p.accountId) && !away.has(p.accountId) && isHandsOn(p)
      ) || null;
    summary[risk] += 1;
    if (exposedNow) summary.exposedNow += 1;
    return { ...area, baseRisk, risk, exposedNow, awayExperts, backup };
  });
  return { ...report, areas, summary, awayAccountIds: [...away] };
}
