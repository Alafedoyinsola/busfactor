// Checks that the demo scenario tells the story we expect once scored. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../src/engine/scoring.js';
import { CAST, DEMO_LABEL, ISSUES } from '../src/demo/scenario.js';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const person = (role) => ({ accountId: role, displayName: CAST[role], accountType: 'atlassian' });
const CATEGORY = { done: 'done', progress: 'indeterminate', todo: 'new' };

// Build issues shaped like Jira search results, the way they'll look after seeding.
const issues = ISSUES.map(([label, role, status], i) => ({
  key: `TD-${i + 1}`,
  fields: {
    labels: [label, DEMO_LABEL],
    components: [],
    assignee: person(role),
    reporter: person('pm'),
    status: { statusCategory: { key: CATEGORY[status] } },
    resolutiondate: status === 'done' ? new Date(NOW).toISOString() : null,
    created: new Date(NOW).toISOString(),
    updated: new Date(NOW).toISOString(),
    comment: { comments: [] },
  },
}));

test('demo scenario produces the intended risk levels', () => {
  const report = buildReport(issues, { now: NOW });
  const risk = Object.fromEntries(report.areas.map((a) => [a.name, a.risk]));
  assert.deepEqual(risk, {
    Payments: 'critical',
    Refunds: 'critical',
    'Auth SSO': 'critical',
    'Data export': 'critical',
    'Tax engine': 'high',
    Notifications: 'high',
    Reporting: 'medium',
    'Mobile app': 'medium',
    Search: 'low',
  });
  // The marker label must never show up as a knowledge area.
  assert.ok(!report.areas.some((a) => a.key.startsWith('bf-demo')));
  // Emma is the headline single point of failure.
  assert.equal(report.people[0].displayName, 'Emma Paris');
  assert.deepEqual(report.people[0].areas.map((a) => a.name).sort(), ['Payments', 'Refunds']);
});

test('marking Emma away exposes Payments and Refunds, with Max as the refunds backup', () => {
  const report = buildReport(issues, { now: NOW, awayAccountIds: ['emma'] });
  const refunds = report.areas.find((a) => a.key === 'refunds');
  assert.equal(refunds.exposedNow, true);
  assert.equal(refunds.backup.displayName, 'Max Taylor');
  assert.equal(report.summary.exposedNow, 2);
  // Nobody else has hands-on Payments experience: the PM only reported issues, so no backup.
  assert.equal(report.areas.find((a) => a.key === 'payments').backup, null);
});
