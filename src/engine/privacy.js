/**
 * Pure helpers for personal-data housekeeping (Atlassian user privacy requirements).
 *
 * Bus Factor stores account IDs (and display names) in two places in Forge storage:
 *   report:<PROJECT>  cached reports (contributors, experts, backups, people at risk)
 *   away:<PROJECT>    the list of people marked away / leaving
 *
 * Once a week we report every stored real account ID to Atlassian's personal data reporting API.
 * For accounts that come back "closed" we erase them everywhere; for "updated" accounts we drop
 * any cached report mentioning them (it's rebuilt from Jira on the next view or nightly scan).
 */
import { isSampleAccount } from './personas.js';

// Used as "when we got this data" for away-list entries, whose time isn't recorded.
// An early date only makes Atlassian report more "updated" accounts, which is the safe side.
const UNKNOWN_TIME = '2020-01-01T00:00:00.000Z';

/** Every real account ID mentioned in a cached report. */
export function accountIdsInReport(report) {
  const ids = new Set();
  const add = (person) => person && person.accountId && !isSampleAccount(person.accountId) && ids.add(person.accountId);
  for (const area of (report && report.areas) || []) {
    (area.contributors || []).forEach(add);
    (area.experts || []).forEach(add);
    add(area.backup);
  }
  ((report && report.people) || []).forEach(add);
  return ids;
}

/**
 * Build the list for privacy.reportPersonalData from stored records.
 * @param {{key: string, value: object}[]} reports  report:* entries
 * @param {{key: string, value: string[]}[]} awayLists away:* entries
 * Returns [{ accountId, updatedAt }] with one entry per account (the oldest time we hold).
 */
export function accountsToReport(reports, awayLists) {
  const oldest = new Map();
  const note = (accountId, time) => {
    if (!accountId || isSampleAccount(accountId)) return;
    const current = oldest.get(accountId);
    if (!current || time < current) oldest.set(accountId, time);
  };
  for (const { value } of reports) {
    const time = (value && value.generatedAt) || UNKNOWN_TIME;
    for (const id of accountIdsInReport(value)) note(id, time);
  }
  for (const { value } of awayLists) {
    for (const id of value || []) note(id, UNKNOWN_TIME);
  }
  return [...oldest.entries()].map(([accountId, updatedAt]) => ({ accountId, updatedAt }));
}

/**
 * Decide what to change, given Atlassian's answer.
 * @param updates [{ accountId, status: 'closed' | 'updated' }]
 * Returns { awayChanges: [{ key, value }], reportKeysToDelete: string[] }.
 */
export function planErasure(updates, reports, awayLists) {
  const closed = new Set(updates.filter((u) => u.status === 'closed').map((u) => u.accountId));
  const affected = new Set(updates.map((u) => u.accountId));

  const awayChanges = awayLists
    .filter(({ value }) => (value || []).some((id) => closed.has(id)))
    .map(({ key, value }) => ({ key, value: value.filter((id) => !closed.has(id)) }));

  const reportKeysToDelete = reports
    .filter(({ value }) => [...accountIdsInReport(value)].some((id) => affected.has(id)))
    .map(({ key }) => key);

  return { awayChanges, reportKeysToDelete };
}
