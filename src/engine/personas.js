/**
 * Sample people for the built-in sample data.
 *
 * Sample issues are created UNASSIGNED in Jira (so nobody real is assigned work or notified,
 * and it works on a site with a single user). Each sample issue instead carries labels that
 * name its sample people:
 *
 *   bf-demo-as-<role>   the person who worked on it (acts as the assignee)
 *   bf-demo-by-<role>   the person who raised it    (acts as the reporter)
 *
 * The scoring engine turns those labels into virtual people with account IDs like
 * "sample:emma". Pure module (no Forge calls).
 */

export const SAMPLE_LABEL = 'bf-demo-seed';
export const SAMPLE_ACCOUNT_PREFIX = 'sample:';

// role -> display name shown in Bus Factor.
export const SAMPLE_PEOPLE = {
  emma: 'Emma Paris',
  kevin: 'Kevin Campbell',
  ada: 'Ada Isadora',
  cassi: 'Cassi Owens',
  ryan: 'Ryan Lee',
  max: 'Max Taylor',
  pm: 'Alana Grant',
};

export const workedLabel = (role) => `bf-demo-as-${role}`;
export const raisedLabel = (role) => `bf-demo-by-${role}`;

export function isSampleAccount(accountId) {
  return typeof accountId === 'string' && accountId.startsWith(SAMPLE_ACCOUNT_PREFIX);
}

function samplePerson(role) {
  if (!Object.prototype.hasOwnProperty.call(SAMPLE_PEOPLE, role)) return null;
  return { accountId: `${SAMPLE_ACCOUNT_PREFIX}${role}`, displayName: SAMPLE_PEOPLE[role], accountType: 'sample' };
}

/**
 * Read the sample people from an issue's labels.
 * Returns { assignee, reporter } (each a person object or null).
 */
export function samplePeopleFromLabels(labels) {
  let assignee = null;
  let reporter = null;
  for (const label of labels || []) {
    if (label.startsWith('bf-demo-as-')) assignee = samplePerson(label.slice('bf-demo-as-'.length)) || assignee;
    if (label.startsWith('bf-demo-by-')) reporter = samplePerson(label.slice('bf-demo-by-'.length)) || reporter;
  }
  return { assignee, reporter };
}
