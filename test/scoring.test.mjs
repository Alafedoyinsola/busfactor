// Unit tests for the pure scoring engine. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  areasForIssue,
  buildReport,
  busFactorFromPoints,
  looksLikeBot,
  prettyLabel,
  recencyFactor,
  HALF_LIFE_DAYS,
} from '../src/engine/scoring.js';

const NOW = new Date('2026-12-01T00:00:00Z').getTime();
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();

const alice = { accountId: 'a1', displayName: 'Alice Ng', accountType: 'atlassian' };
const bob = { accountId: 'b2', displayName: 'Bob Diaz', accountType: 'atlassian' };
const carol = { accountId: 'c3', displayName: 'Carol Ito', accountType: 'atlassian' };
const bot = { accountId: 'x9', displayName: 'Automation', accountType: 'app' };

/** Build a minimal Jira issue shaped like /rest/api/3/search/jql output. */
function issue(key, { components = [], labels = [], parent, assignee, reporter, done = true, age = 10, comments = [] }) {
  return {
    key,
    fields: {
      components: components.map((name) => ({ name })),
      labels,
      parent,
      assignee,
      reporter,
      status: { statusCategory: { key: done ? 'done' : 'indeterminate' } },
      resolutiondate: done ? daysAgo(age) : null,
      created: daysAgo(age + 5),
      updated: daysAgo(age),
      comment: { comments: comments.map(([author, a]) => ({ author, created: daysAgo(a) })) },
    },
  };
}

test('recency halves after one half-life', () => {
  assert.equal(recencyFactor(daysAgo(0), NOW), 1);
  assert.ok(Math.abs(recencyFactor(daysAgo(HALF_LIFE_DAYS), NOW) - 0.5) < 1e-9);
  assert.equal(recencyFactor(null, NOW), 0);
});

test('areas prefer components, then labels, then epic', () => {
  assert.deepEqual(areasForIssue(issue('A-1', { components: ['Billing'], labels: ['x'] })).map((a) => a.id), ['component:Billing']);
  assert.deepEqual(areasForIssue(issue('A-2', { labels: ['search'] })).map((a) => a.id), ['label:search']);
  assert.deepEqual(
    areasForIssue(issue('A-3', { parent: { key: 'A-100', fields: { summary: 'Checkout v2' } } })).map((a) => a.name),
    ['Checkout v2']
  );
  assert.deepEqual(areasForIssue(issue('A-4', {})), []);
});

test('labels become readable area names', () => {
  assert.equal(prettyLabel('auth-sso'), 'Auth SSO');
  assert.equal(prettyLabel('data_export'), 'Data export');
  assert.equal(prettyLabel('payments'), 'Payments');
  assert.equal(prettyLabel('iOS-release'), 'iOS release');
  assert.equal(prettyLabel('public-api'), 'Public API');
});

test('bus factor is the smallest group holding more than half', () => {
  assert.equal(busFactorFromPoints([10, 1, 1]), 1);
  assert.equal(busFactorFromPoints([5, 5]), 2); // exactly 50% is not "more than half"
  assert.equal(busFactorFromPoints([3, 3, 3, 3]), 3);
  assert.equal(busFactorFromPoints([]), 0);
});

test('a single dominant expert is critical, a shared area is healthy', () => {
  const issues = [
    // Billing: Alice does everything.
    ...[1, 2, 3, 4].map((n) => issue(`PAY-${n}`, { components: ['Billing'], assignee: alice, reporter: alice })),
    issue('PAY-5', { components: ['Billing'], assignee: alice, reporter: bob }),
    // Bob fixed one small Billing bug, so he has some hands-on knowledge.
    issue('PAY-6', { components: ['Billing'], assignee: bob, reporter: alice, done: false }),
    // Search: Alice, Bob and Carol share the work evenly.
    ...[alice, bob, carol, alice, bob, carol].map((who, i) => issue(`SRC-${i}`, { components: ['Search'], assignee: who, reporter: who })),
  ];
  const report = buildReport(issues, { now: NOW });
  const billing = report.areas.find((a) => a.name === 'Billing');
  const search = report.areas.find((a) => a.name === 'Search');

  assert.equal(billing.busFactor, 1);
  assert.equal(billing.risk, 'critical');
  assert.equal(billing.experts[0].displayName, 'Alice Ng');
  assert.deepEqual(billing.experts[0].evidence.slice(0, 2), ['PAY-1', 'PAY-2']);
  assert.equal(billing.backup.displayName, 'Bob Diaz');

  assert.ok(search.busFactor >= 2);
  assert.notEqual(search.risk, 'critical');

  // Riskiest areas come first, and Alice is listed as a single point of failure.
  assert.equal(report.areas[0].name, 'Billing');
  assert.equal(report.people[0].displayName, 'Alice Ng');
  assert.equal(report.summary.critical, 1);
});

test('marking the only expert as away makes the area exposed and critical', () => {
  const issues = [1, 2, 3].map((n) => issue(`OPS-${n}`, { labels: ['deploys'], assignee: bob, reporter: carol }));
  issues.push(issue('OPS-4', { labels: ['deploys'], assignee: carol, reporter: bob, done: false }));
  const report = buildReport(issues, { now: NOW, awayAccountIds: ['b2'] });
  const area = report.areas[0];
  assert.equal(area.exposedNow, true);
  assert.equal(area.risk, 'critical');
  assert.deepEqual(area.awayExperts, ['b2']);
  assert.equal(area.backup.displayName, 'Carol Ito');
});

test('bot-like accounts are ignored even when they are regular accounts', () => {
  assert.equal(looksLikeBot('field-demo-bot'), true);
  assert.equal(looksLikeBot('provision-fy26-5-bot'), true);
  assert.equal(looksLikeBot('Jira Automation'), true);
  assert.equal(looksLikeBot('Ada Abbott'), false);
  assert.equal(looksLikeBot('Robot Smith'), false);
  const botLike = { accountId: 'b0t', displayName: 'field-demo-bot', accountType: 'atlassian' };
  const issues = [1, 2, 3].map((n) => issue(`B-${n}`, { components: ['Core'], assignee: alice, reporter: botLike }));
  assert.ok(!buildReport(issues, { now: NOW }).areas[0].contributors.some((p) => p.accountId === 'b0t'));
});

test('people who only reported issues are never suggested as backup', () => {
  const issues = [1, 2, 3].map((n) => issue(`R-${n}`, { components: ['Ledger'], assignee: alice, reporter: carol }));
  assert.equal(buildReport(issues, { now: NOW }).areas[0].backup, null);
});

test('bots are ignored and comments are capped per person', () => {
  const chatty = Array.from({ length: 20 }, () => [carol, 1]);
  const issues = [issue('X-1', { components: ['API'], assignee: bot, reporter: alice, comments: chatty })];
  const area = buildReport(issues, { now: NOW }).areas[0];
  assert.ok(!area.contributors.some((p) => p.accountId === 'x9'));
  assert.equal(area.contributors.find((p) => p.accountId === 'c3').commented, 3);
});

test('a project that went quiet is measured from its latest activity, not from today', () => {
  // Everything happened ~600 days ago; anchoring on "today" would decay it all to nothing.
  const issues = [1, 2, 3, 4].map((n) => issue(`OLD-${n}`, { components: ['Core'], assignee: alice, reporter: alice, age: 600 + n }));
  // Plus one ancient issue that falls outside the 12-month window before the latest activity.
  issues.push(issue('OLD-99', { components: ['Core'], assignee: bob, reporter: bob, age: 1200 }));
  const report = buildReport(issues, { now: NOW });
  const core = report.areas[0];
  assert.equal(core.risk, 'critical');
  assert.equal(report.issueCount, 4);
  assert.ok(!core.contributors.some((p) => p.accountId === 'b2'));
  assert.equal(report.activityUntil, daysAgo(601));
});

test('areas with too little activity are reported as unknown, not alarming', () => {
  // One open issue (2 points) is not enough evidence to call anyone a single point of failure.
  const issues = [issue('Z-1', { components: ['Legacy'], assignee: alice, done: false })];
  assert.equal(buildReport(issues, { now: NOW }).areas[0].risk, 'unknown');
});
