/**
 * Weekly personal-data housekeeping (scheduled trigger "busfactor-privacy").
 *
 * Reports every real account ID Bus Factor stores to Atlassian's personal data reporting API,
 * then erases closed accounts from away lists and deletes cached reports that mention closed or
 * updated accounts (they are rebuilt from Jira on the next view or nightly scan).
 * See src/engine/privacy.js for the pure decision logic.
 */
import { privacy } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { accountsToReport, planErasure } from './engine/privacy';

/** Read every stored record whose key starts with `prefix` (follows pagination). */
async function readAll(prefix) {
  const records = [];
  let cursor;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    records.push(...page.results.map(({ key, value }) => ({ key, value })));
    cursor = page.nextCursor;
  } while (cursor);
  return records;
}

export async function privacySweep() {
  const [reports, awayLists] = await Promise.all([readAll('report:'), readAll('away:')]);
  const accounts = accountsToReport(reports, awayLists);
  if (accounts.length === 0) return;

  // The helper batches requests of more than 90 accounts for us.
  const updates = (await privacy.reportPersonalData(accounts)) || [];
  if (updates.length === 0) {
    console.log(`Privacy sweep: ${accounts.length} accounts checked, no action needed.`);
    return;
  }

  const { awayChanges, reportKeysToDelete } = planErasure(updates, reports, awayLists);
  await Promise.all([
    ...awayChanges.map(({ key, value }) => kvs.set(key, value)),
    ...reportKeysToDelete.map((key) => kvs.delete(key)),
  ]);
  // Counts only: never log account IDs.
  console.log(
    `Privacy sweep: ${accounts.length} checked, ${updates.length} closed/updated, ` +
      `${awayChanges.length} away lists cleaned, ${reportKeysToDelete.length} cached reports dropped.`
  );
}
