/**
 * Backend entry points for Bus Factor. Each export is referenced by a `function` module in
 * manifest.yml:
 *
 *   handler        -> resolver for the Jira project page (Custom UI calls it via invoke())
 *   agentReport          -> Rovo action "get-bus-factor-report"
 *   getHandoverContext   -> Rovo action "get-handover-context"   (see handover.js)
 *   createHandoverPlan   -> Rovo action "create-handover-plan"   (see handover.js)
 *   nightlyScan    -> scheduled trigger that refreshes every project's report once a day
 */
import Resolver from '@forge/resolver';
import { asApp, asUser } from '@forge/api';
import { continueDemo, removeDemo, seedDemo } from './demo/seed';
import { confluencePagesFor } from './graph';
import { isValidProjectKey, listProjectKeys, userCanManageProject, userHasProjectPermission } from './jira/issues';
import {
  applyAwayList,
  computeAndStoreReport,
  getAwayList,
  getCachedReport,
  isStale,
  loadReportForUser,
  projectKeyFromAction,
  setAway,
} from './service';

// Rovo actions for the handover workflow live in their own module.
export { createHandoverPlan, getHandoverContext } from './handover';
// Weekly user-privacy housekeeping (scheduled trigger).
export { privacySweep } from './privacy';

// Minimum time between forced refreshes of the same project's report.
const REFRESH_COOLDOWN_MS = 30 * 1000;

// Atlassian account IDs are opaque strings like "712020:be57..." or "5b10a2844c20165700ede21g".
const ACCOUNT_ID_PATTERN = /^[a-zA-Z0-9:_-]{1,128}$/;

const resolver = new Resolver();

/**
 * Read the project key from the module context (set by Jira), never from the payload: the
 * payload comes from the browser and could be tampered with.
 */
function projectKeyFromContext(context) {
  const key = context && context.extension && context.extension.project && context.extension.project.key;
  if (!isValidProjectKey(key)) throw new Error('This page must be opened from a Jira project.');
  return key;
}

/**
 * getReport: returns the bus factor report for the current project.
 * payload.refresh = true forces a recompute.
 */
resolver.define('getReport', async ({ payload, context }) => {
  const projectKey = projectKeyFromContext(context);

  // Explicit authorization check: cached data was possibly computed by the nightly scan
  // (as the app), so we confirm this user may browse the project before returning it.
  if (!(await userHasProjectPermission(projectKey, 'BROWSE_PROJECTS'))) {
    throw new Error('You do not have permission to view this project.');
  }

  let report = await getCachedReport(projectKey);
  // A forced refresh re-reads up to 1,000 issues, so ignore repeats within a short cooldown.
  const recentlyComputed = report && Date.now() - new Date(report.generatedAt).getTime() < REFRESH_COOLDOWN_MS;
  if ((payload && payload.refresh && !recentlyComputed) || isStale(report)) {
    // Recompute as the user, so Jira's own permission checks apply to the data we read.
    report = await computeAndStoreReport(asUser(), projectKey);
  }

  const canManage = await userCanManageProject(projectKey);
  // Sample-data tools (load/remove) are offered to project or Jira admins only.
  const demoTools = canManage;
  return { ...applyAwayList(report, await getAwayList(projectKey)), canManage, demoTools };
});

/**
 * seedDemo / continueDemo / removeDemo: load or delete the built-in "Tally" sample data.
 * Restricted to project or Jira admins; Jira additionally enforces create/delete permissions.
 */
async function runDemoTool(context, tool) {
  const projectKey = projectKeyFromContext(context);
  if (!(await userCanManageProject(projectKey))) {
    throw new Error('Only project or Jira administrators can load or remove sample data.');
  }
  const result = await tool(projectKey);
  // While statuses are still being set, skip the (slow) recompute; the page calls again.
  if (result.remaining > 0) return { result, report: null };
  // Recompute straight away so the heatmap reflects the change.
  const report = await computeAndStoreReport(asUser(), projectKey);
  return { result, report: { ...applyAwayList(report, await getAwayList(projectKey)), canManage: true, demoTools: true } };
}

resolver.define('seedDemo', ({ context }) => runDemoTool(context, seedDemo));
resolver.define('continueDemo', ({ context }) => runDemoTool(context, continueDemo));
resolver.define('removeDemo', ({ context }) => runDemoTool(context, removeDemo));

/**
 * setAway: mark a person as away / leaving (or back). Restricted to project admins because it
 * changes what everyone in the project sees.
 */
resolver.define('setAway', async ({ payload, context }) => {
  const projectKey = projectKeyFromContext(context);
  const accountId = payload && payload.accountId;
  if (typeof accountId !== 'string' || !ACCOUNT_ID_PATTERN.test(accountId)) throw new Error('Invalid account ID.');

  if (!(await userCanManageProject(projectKey))) {
    throw new Error('Only project or Jira administrators can change who is away.');
  }

  const awayList = await setAway(projectKey, accountId, Boolean(payload.away));
  const report = await getCachedReport(projectKey);
  return report ? { ...applyAwayList(report, awayList), canManage: true } : null;
});

/**
 * getExpertDocs: Teamwork Graph "documentation footprint" for one person shown on the page.
 * Only answers for people who appear in this project's report, so the page can't be used to
 * probe arbitrary users. Results are permission-filtered by Teamwork Graph for the caller.
 */
resolver.define('getExpertDocs', async ({ payload, context }) => {
  const projectKey = projectKeyFromContext(context);
  const accountId = payload && payload.accountId;
  if (typeof accountId !== 'string' || !ACCOUNT_ID_PATTERN.test(accountId)) throw new Error('Invalid account ID.');
  if (!(await userHasProjectPermission(projectKey, 'BROWSE_PROJECTS'))) {
    throw new Error('You do not have permission to view this project.');
  }
  const report = await getCachedReport(projectKey);
  const known = report && report.areas.some((a) => a.contributors.some((p) => p.accountId === accountId));
  if (!known) return { available: false, reason: 'not-in-report' };
  return confluencePagesFor(accountId);
});

export const handler = resolver.getDefinitions();

/**
 * Rovo action: summarise knowledge risk for a project so the agent can talk about it.
 * Returns compact JSON — the agent turns it into prose.
 */
export async function agentReport(payload) {
  // Actions run as the user who is chatting; loadReportForUser checks they can browse the
  // project and prefers the page context over the LLM-extracted project key.
  const projectKey = projectKeyFromAction(payload);
  const { report, error } = await loadReportForUser(projectKey);
  if (error) return { error };

  // Keep the payload small: the agent only needs the riskiest areas and the evidence.
  return {
    projectKey,
    generatedAt: report.generatedAt,
    issuesAnalysed: report.issueCount,
    summary: report.summary,
    riskiestAreas: report.areas
      .filter((a) => a.risk === 'critical' || a.risk === 'high' || a.exposedNow)
      .slice(0, 10)
      .map((a) => ({
        area: a.name,
        kind: a.kind,
        risk: a.risk,
        busFactor: a.busFactor,
        expertAwayNow: a.exposedNow,
        experts: a.experts.map((e) => ({ name: e.displayName, accountId: e.accountId, knowledgeShare: e.share, exampleIssues: e.evidence })),
        suggestedBackup: a.backup ? { name: a.backup.displayName, accountId: a.backup.accountId, knowledgeShare: a.backup.share } : null,
      })),
    peopleWhoAreSinglePointsOfFailure: report.people.map((p) => ({ name: p.displayName, accountId: p.accountId, areas: p.areas.map((a) => a.name) })),
  };
}

/**
 * Scheduled trigger: refresh every project's report once a day so the page opens instantly.
 * Runs without a user, so it must use asApp(). Errors for one project don't stop the others.
 */
export async function nightlyScan() {
  const startedAt = Date.now();
  const BUDGET_MS = 13 * 60 * 1000; // stop before the 15-minute function timeout
  const projectKeys = await listProjectKeys(asApp());

  for (const projectKey of projectKeys) {
    if (Date.now() - startedAt > BUDGET_MS) {
      console.warn(`Nightly scan stopped early after ${projectKey}; time budget reached.`);
      break;
    }
    try {
      const report = await computeAndStoreReport(asApp(), projectKey);
      console.log(`Scanned ${projectKey}: ${report.areaCount} areas, ${report.summary.critical} critical.`);
    } catch (error) {
      console.error(`Failed to scan ${projectKey}: ${error.message}`);
    }
  }
}
