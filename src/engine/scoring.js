/**
 * Bus Factor scoring engine.
 *
 * This module is deliberately "pure": it takes plain JavaScript objects (Jira issues that
 * have already been fetched) and returns plain objects (a risk report). It never calls a
 * Forge API, which means we can unit-test it locally with `node --test` and reuse it from
 * the project page resolver, the nightly scheduled scan and the Rovo agent action.
 *
 * Core idea
 * ---------
 * 1. Every issue belongs to one or more "knowledge areas" (its components, otherwise its
 *    labels, otherwise its parent epic).
 * 2. Every person who touched the issue earns "knowledge points" for each of its areas:
 *    resolving it is worth the most, commenting less, reporting least.
 * 3. Points fade over time (a half-life), because someone who fixed the billing service
 *    three years ago probably doesn't remember it as well as someone who fixed it last week.
 * 4. An area's BUS FACTOR is the smallest number of people who together hold more than half
 *    of that area's knowledge points. A bus factor of 1 means one person leaving would take
 *    most of the know-how with them.
 */

import { SAMPLE_LABEL, samplePeopleFromLabels } from './personas.js';

// How much each kind of contribution is worth. Tuned so that "did the work" dominates
// "talked about the work", which dominates "asked for the work".
export const WEIGHTS = {
  resolvedAssignee: 5, // assignee of an issue that reached a Done status
  openAssignee: 2, // assignee of an issue still in progress
  comment: 1, // each comment (capped per person per issue, see MAX_COMMENTS_COUNTED)
  reporter: 0.5, // person who raised the issue
};

// One very chatty person shouldn't win an area just by commenting 40 times on one ticket.
export const MAX_COMMENTS_COUNTED = 3;

// Knowledge loses half its weight every HALF_LIFE_DAYS days.
export const HALF_LIFE_DAYS = 120;

// An area needs at least this many (decayed) points before we trust its score. Below this
// we report it as "insufficient data" rather than raising a false alarm.
export const MIN_AREA_POINTS = 4;

// Share of an area's knowledge that "the experts" must jointly hold (classic truck-factor
// definitions use "more than half").
export const COVERAGE_THRESHOLD = 0.5;

// Only issues updated within this many days of the project's latest activity are scored.
export const LOOKBACK_DAYS = 365;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The moment we measure "how long ago" from: the project's most recent issue update, or
 * `now` if that is earlier. Anchoring on the latest activity (rather than today) means a
 * project that went quiet six months ago still shows who knew what when it was active,
 * instead of every score decaying towards zero.
 */
export function activityAnchor(issues, now = Date.now()) {
  let latest = 0;
  for (const issue of issues) {
    const t = new Date((issue.fields && issue.fields.updated) || 0).getTime();
    if (!Number.isNaN(t) && t > latest) latest = t;
  }
  return latest > 0 ? Math.min(latest, now) : now;
}

/**
 * Exponential decay: 1.0 for something that happened today, 0.5 after one half-life, etc.
 * Future dates (clock skew) are treated as "today".
 */
export function recencyFactor(dateString, now = Date.now()) {
  if (!dateString) return 0;
  const time = new Date(dateString).getTime();
  if (Number.isNaN(time)) return 0;
  const ageDays = Math.max(0, (now - time) / DAY_MS);
  return Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
}

// Short words that read better upper-cased when a label is turned into a display name.
const ACRONYMS = new Set(['api', 'sso', 'ui', 'ux', 'ci', 'cd', 'sdk', 'gdpr', 'vat', 'sql', 'ios', 'qa', 'db', 'aws', 'gcp', 'mfa', 'saml', 'crm', 'erp', 'seo', 'ml', 'ai']);

/**
 * Turn a Jira label like "auth-sso" or "data_export" into "Auth SSO" / "Data export".
 * Labels can't contain spaces, so teams use dashes/underscores; this makes the heatmap readable.
 */
export function prettyLabel(label) {
  const words = label.split(/[-_.]+/).filter(Boolean);
  if (!words.length) return label;
  return words
    .map((word, i) => {
      const lower = word.toLowerCase();
      if (word !== lower) return word; // keep deliberate casing such as "iOS" or "OAuth"
      if (ACRONYMS.has(lower)) return lower.toUpperCase();
      return i === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(' ');
}

/**
 * Decide which knowledge areas an issue belongs to.
 * Preference order: components -> labels -> parent epic. Issues with none of these are
 * skipped (we can't say what knowledge they represent).
 */
export function areasForIssue(issue) {
  const fields = issue.fields || {};
  const components = (fields.components || []).map((c) => c.name).filter(Boolean);
  if (components.length) return components.map((name) => ({ id: `component:${name}`, name, kind: 'component', key: name }));

  // Labels starting with "bf-demo" are internal markers on seeded demo data, not knowledge areas.
  const labels = (fields.labels || []).filter((label) => label && !label.startsWith('bf-demo'));
  if (labels.length) return labels.map((label) => ({ id: `label:${label}`, name: prettyLabel(label), kind: 'label', key: label }));

  const parent = fields.parent;
  if (parent && parent.key) {
    const name = (parent.fields && parent.fields.summary) || parent.key;
    return [{ id: `epic:${parent.key}`, name, kind: 'epic', key: parent.key }];
  }
  return [];
}

/**
 * Turn one issue into a list of { accountId, displayName, points, kind } contributions.
 */
export function contributionsForIssue(issue, now = Date.now()) {
  const fields = issue.fields || {};
  const contributions = [];
  const isDone = fields.status && fields.status.statusCategory && fields.status.statusCategory.key === 'done';

  // Sample data names its (virtual) people in labels instead of real Jira users.
  const sample = samplePeopleFromLabels(fields.labels);
  const assignee = sample.assignee || fields.assignee;
  const reporter = sample.reporter || fields.reporter;

  // Assignee: the person who did (or is doing) the work.
  if (assignee && assignee.accountId) {
    const when = fields.resolutiondate || fields.updated;
    contributions.push({
      user: assignee,
      points: (isDone ? WEIGHTS.resolvedAssignee : WEIGHTS.openAssignee) * recencyFactor(when, now),
      kind: isDone ? 'resolved' : 'assigned',
    });
  }

  // Reporter: knows the problem space, less so the solution.
  if (reporter && reporter.accountId) {
    contributions.push({
      user: reporter,
      points: WEIGHTS.reporter * recencyFactor(fields.created, now),
      kind: 'reported',
    });
  }

  // Commenters: count up to MAX_COMMENTS_COUNTED comments per person on this issue.
  const comments = (fields.comment && fields.comment.comments) || [];
  const commentCounts = new Map();
  for (const comment of comments) {
    const author = comment.author;
    if (!author || !author.accountId) continue;
    const seen = commentCounts.get(author.accountId) || 0;
    if (seen >= MAX_COMMENTS_COUNTED) continue;
    commentCounts.set(author.accountId, seen + 1);
    contributions.push({
      user: author,
      points: WEIGHTS.comment * recencyFactor(comment.created, now),
      kind: 'commented',
    });
  }

  // Ignore bots/app users: they don't hold knowledge that walks out the door. Some service
  // accounts are ordinary "atlassian" accounts, so also skip obvious bot names.
  return contributions.filter((c) => c.user.accountType !== 'app' && !looksLikeBot(c.user.displayName) && c.points > 0);
}

/**
 * Heuristic for service accounts that look like people ("field-demo-bot", "Jira Automation").
 * Matches "bot" as a separate word or dash/underscore-separated part, so "Abbott" is not a bot.
 */
export function looksLikeBot(displayName) {
  if (!displayName) return false;
  return /(^|[\s_-])bot($|[\s_-])/i.test(displayName) || /\bautomation\b/i.test(displayName);
}

/**
 * Smallest number of top contributors whose combined points exceed COVERAGE_THRESHOLD of
 * the area total. `sortedPoints` must be sorted descending.
 */
export function busFactorFromPoints(sortedPoints) {
  const total = sortedPoints.reduce((sum, p) => sum + p, 0);
  if (total <= 0) return 0;
  let running = 0;
  for (let i = 0; i < sortedPoints.length; i += 1) {
    running += sortedPoints[i];
    if (running / total > COVERAGE_THRESHOLD) return i + 1;
  }
  return sortedPoints.length;
}

/**
 * Map a bus factor and how dominant the top person is to a risk level the UI can colour.
 */
export function riskLevel(busFactor, topShare, totalPoints) {
  if (totalPoints < MIN_AREA_POINTS) return 'unknown';
  if (busFactor <= 1) return topShare >= 0.7 ? 'critical' : 'high';
  if (busFactor === 2) return 'medium';
  return 'low';
}

/**
 * Find a knowledge area by what a person (or LLM) would call it: its display name
 * ("Auth SSO"), its raw key ("auth-sso"), or its id ("label:auth-sso"). Case-insensitive and
 * tolerant of spaces vs dashes. Falls back to a partial match ("auth" -> "Auth SSO").
 */
export function findArea(areas, query) {
  if (!query || typeof query !== 'string') return null;
  const norm = (s) => String(s || '').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
  const q = norm(query.replace(/^(component|label|epic):/i, ''));
  if (!q) return null;
  return (
    areas.find((a) => norm(a.name) === q || norm(a.key) === q || norm(a.id) === norm(query)) ||
    areas.find((a) => norm(a.name).includes(q) || q.includes(norm(a.name))) ||
    null
  );
}

/** Has this person been assigned to (or resolved) at least one issue in the area? */
export function isHandsOn(person) {
  return person.resolved + person.assigned > 0;
}

const RISK_ORDER ={ critical: 0, high: 1, medium: 2, low: 3, unknown: 4 };

/**
 * Build the full report for a set of issues.
 *
 * @param {object[]} issues     Jira issues from /rest/api/3/search/jql
 * @param {object}   options
 * @param {string[]} options.awayAccountIds  people currently away/leaving
 * @param {number}   options.now             override "now" (for tests)
 */
export function buildReport(allIssues, { awayAccountIds = [], now: realNow = Date.now() } = {}) {
  const away = new Set(awayAccountIds);

  // Measure recency from the latest activity, and drop issues older than the lookback window.
  const now = activityAnchor(allIssues, realNow);
  const cutoff = now - LOOKBACK_DAYS * DAY_MS;
  const issues = allIssues.filter((issue) => {
    const t = new Date((issue.fields && issue.fields.updated) || 0).getTime();
    return !Number.isNaN(t) && t >= cutoff;
  });
  // areaId -> { area, total, issueCount, people: Map(accountId -> person) }
  const areas = new Map();

  for (const issue of issues) {
    const issueAreas = areasForIssue(issue);
    if (!issueAreas.length) continue;
    const contributions = contributionsForIssue(issue, now);

    for (const area of issueAreas) {
      if (!areas.has(area.id)) {
        areas.set(area.id, { ...area, total: 0, issueCount: 0, people: new Map() });
      }
      const bucket = areas.get(area.id);
      bucket.issueCount += 1;

      for (const c of contributions) {
        const id = c.user.accountId;
        if (!bucket.people.has(id)) {
          bucket.people.set(id, {
            accountId: id,
            displayName: c.user.displayName || 'Unknown user',
            avatarUrl: (c.user.avatarUrls && c.user.avatarUrls['48x48']) || null,
            points: 0,
            resolved: 0,
            commented: 0,
            reported: 0,
            assigned: 0,
            evidence: [],
          });
        }
        const person = bucket.people.get(id);
        person.points += c.points;
        person[c.kind] += 1;
        // Keep a few example issue keys so the UI (and the Rovo agent) can show *why*.
        if (person.evidence.length < 5 && !person.evidence.includes(issue.key)) person.evidence.push(issue.key);
        bucket.total += c.points;
      }
    }
  }

  const result = [];
  for (const bucket of areas.values()) {
    const people = [...bucket.people.values()].sort((a, b) => b.points - a.points);
    const bf = busFactorFromPoints(people.map((p) => p.points));
    const topShare = bucket.total > 0 && people.length ? people[0].points / bucket.total : 0;
    const experts = people.slice(0, Math.max(bf, 1));
    const awayExperts = experts.filter((p) => away.has(p.accountId));

    // If every expert is away, the area is effectively orphaned right now.
    const baseRisk = riskLevel(bf, topShare, bucket.total);
    let risk = baseRisk;
    const exposedNow = awayExperts.length > 0 && risk !== 'unknown';
    if (exposedNow && awayExperts.length === experts.length) risk = 'critical';

    // Suggested backup: the strongest contributor who is NOT an expert, NOT away, and has
    // actually worked on an issue here (only reporting or commenting isn't hands-on knowledge).
    const backup = people.find((p) => !experts.includes(p) && !away.has(p.accountId) && isHandsOn(p)) || null;

    result.push({
      id: bucket.id,
      name: bucket.name,
      kind: bucket.kind,
      key: bucket.key, // raw component name / label / epic key, for building JQL links
      issueCount: bucket.issueCount,
      totalPoints: round(bucket.total),
      busFactor: bf,
      topShare: round(topShare),
      baseRisk, // risk ignoring who is away (lets us re-apply a changed away list cheaply)
      risk,
      exposedNow,
      awayExperts: awayExperts.map((p) => p.accountId),
      experts: experts.map(publicPerson(bucket.total)),
      backup: backup ? publicPerson(bucket.total)(backup) : null,
      contributors: people.slice(0, 8).map(publicPerson(bucket.total)),
    });
  }

  result.sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || b.totalPoints - a.totalPoints);

  return {
    generatedAt: new Date(realNow).toISOString(),
    // The date the analysis is measured from (latest activity in the project).
    activityUntil: new Date(now).toISOString(),
    issueCount: issues.length,
    // How many analysed issues are built-in sample data (lets the page offer "Remove sample data").
    sampleIssueCount: issues.filter((i) => ((i.fields && i.fields.labels) || []).includes(SAMPLE_LABEL)).length,
    areaCount: result.length,
    summary: summarise(result),
    areas: result,
    people: peopleAtRisk(result),
  };
}

/** Count areas per risk level, for the header stats. */
function summarise(areas) {
  const summary = { critical: 0, high: 0, medium: 0, low: 0, unknown: 0, exposedNow: 0 };
  for (const a of areas) {
    summary[a.risk] += 1;
    if (a.exposedNow) summary.exposedNow += 1;
  }
  return summary;
}

/**
 * "If X leaves tomorrow, these areas lose their expert" — the headline view.
 * Lists each person who is a sole/primary expert of at least one critical or high area.
 */
function peopleAtRisk(areas) {
  const byPerson = new Map();
  for (const area of areas) {
    if (area.risk !== 'critical' && area.risk !== 'high') continue;
    const expert = area.experts[0];
    if (!expert) continue;
    if (!byPerson.has(expert.accountId)) byPerson.set(expert.accountId, { ...expert, areas: [] });
    byPerson.get(expert.accountId).areas.push({ id: area.id, name: area.name, risk: area.risk, share: expert.share });
  }
  return [...byPerson.values()]
    .map(({ share, points, ...rest }) => rest)
    .sort((a, b) => b.areas.length - a.areas.length);
}

function publicPerson(total) {
  return (p) => ({
    accountId: p.accountId,
    displayName: p.displayName,
    avatarUrl: p.avatarUrl,
    points: round(p.points),
    share: total > 0 ? round(p.points / total) : 0,
    resolved: p.resolved,
    commented: p.commented,
    reported: p.reported,
    assigned: p.assigned,
    evidence: p.evidence,
  });
}

function round(n) {
  return Math.round(n * 100) / 100;
}
