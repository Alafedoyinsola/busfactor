// Unit tests for the personal-data housekeeping logic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountIdsInReport, accountsToReport, planErasure } from '../src/engine/privacy.js';

const person = (accountId) => ({ accountId, displayName: accountId });
const report = (generatedAt, ids) => ({
  generatedAt,
  areas: [{ contributors: ids.map(person), experts: [person(ids[0])], backup: ids[1] ? person(ids[1]) : null }],
  people: [person(ids[0])],
});

const reports = [
  { key: 'report:PAY', value: report('2026-12-01T00:00:00.000Z', ['alice', 'bob', 'sample:emma']) },
  { key: 'report:OPS', value: report('2026-11-01T00:00:00.000Z', ['carol', 'alice']) },
];
const awayLists = [
  { key: 'away:PAY', value: ['bob', 'sample:emma'] },
  { key: 'away:OPS', value: ['dave'] },
];

test('sample people are never reported as real accounts', () => {
  assert.deepEqual([...accountIdsInReport(reports[0].value)].sort(), ['alice', 'bob']);
});

test('each stored account is reported once, with the oldest time we hold for it', () => {
  const byId = Object.fromEntries(accountsToReport(reports, awayLists).map((a) => [a.accountId, a.updatedAt]));
  assert.deepEqual(Object.keys(byId).sort(), ['alice', 'bob', 'carol', 'dave']);
  assert.equal(byId.alice, '2026-11-01T00:00:00.000Z');
  assert.equal(byId.bob, '2020-01-01T00:00:00.000Z'); // from an away list: unknown time
});

test('closed accounts are erased from away lists; affected reports are dropped', () => {
  const plan = planErasure(
    [
      { accountId: 'bob', status: 'closed' },
      { accountId: 'carol', status: 'updated' },
    ],
    reports,
    awayLists
  );
  assert.deepEqual(plan.awayChanges, [{ key: 'away:PAY', value: ['sample:emma'] }]);
  assert.deepEqual(plan.reportKeysToDelete.sort(), ['report:OPS', 'report:PAY']);
});

test('no updates means no changes', () => {
  assert.deepEqual(planErasure([], reports, awayLists), { awayChanges: [], reportKeysToDelete: [] });
});
